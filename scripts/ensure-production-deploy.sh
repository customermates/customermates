#!/usr/bin/env bash

# Makes sure a push to main reaches production (.github/workflows/production-deploy-check.yml) and fails unless it did.
# Vercel's Git integration normally starts the production build within seconds; on 2026-11-10 it never received the
# push of #299, so production kept the previous commit. This waits up to WAIT_SECONDS for a production deployment of
# COMMIT_SHA and, only when none exists, starts one for that exact commit.
# On 2026-12-21 the build of ebb135301 ran out of memory while this check, which then stopped as soon as a deployment
# existed, stayed green and production kept serving cedccca91. So it now waits up to BUILD_WAIT_SECONDS for the build to
# end and passes only when it is READY and PRODUCTION_DOMAIN serves that commit (within ALIAS_WAIT_SECONDS). A failed
# build is not started again here: building costs money and a failure needs a person to look at its log.

set -euo pipefail

: "${COMMIT_SHA:?COMMIT_SHA must name the pushed main commit}"
: "${VERCEL_PROJECT_ID:?VERCEL_PROJECT_ID must be configured}"
: "${VERCEL_TEAM_ID:?VERCEL_TEAM_ID must be configured}"
: "${VERCEL_TOKEN:?VERCEL_TOKEN must be configured}"

WAIT_SECONDS="${WAIT_SECONDS:-600}"
BUILD_WAIT_SECONDS="${BUILD_WAIT_SECONDS:-3600}"
ALIAS_WAIT_SECONDS="${ALIAS_WAIT_SECONDS:-300}"
POLL_SECONDS="${POLL_SECONDS:-30}"
PRODUCTION_DOMAIN="${PRODUCTION_DOMAIN:-customermates.com}"

if [[ ! "$COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "COMMIT_SHA must be a full commit SHA." >&2
  exit 1
fi
for value in "$WAIT_SECONDS" "$BUILD_WAIT_SECONDS" "$ALIAS_WAIT_SECONDS" "$POLL_SECONDS"; do
  if [[ ! "$value" =~ ^[0-9]+$ ]]; then
    echo "WAIT_SECONDS, BUILD_WAIT_SECONDS, ALIAS_WAIT_SECONDS and POLL_SECONDS must be whole seconds." >&2
    exit 1
  fi
done
if [[ ! "$PRODUCTION_DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]]; then
  echo "PRODUCTION_DOMAIN must be a host name." >&2
  exit 1
fi

temporary_directory="$(mktemp -d "${TMPDIR:-/tmp}/customermates-production-deploy.XXXXXX")"
trap 'rm -rf "$temporary_directory"' EXIT

encoded_team="$(jq -rn --arg value "$VERCEL_TEAM_ID" '$value | @uri')"
encoded_project="$(jq -rn --arg value "$VERCEL_PROJECT_ID" '$value | @uri')"

# vercel_get PATH_AND_QUERY OUTPUT_FILE: GET from the Vercel API for the configured team; fails on any status but 200.
vercel_get() {
  local status
  status="$(curl --silent --show-error --max-time 60 \
    --request GET \
    --header "Authorization: Bearer ${VERCEL_TOKEN}" \
    --output "$2" \
    --write-out '%{http_code}' \
    "https://api.vercel.com${1}teamId=${encoded_team}")"
  if [[ "$status" != "200" ]]; then
    echo "Vercel returned HTTP $status for ${1%\?*}." >&2
    return 2
  fi
}

# Every read returns 2 when Vercel answers anything but 200, so no caller parses an error body; the wait loops treat
# that as "not yet" and poll again.
existing_deployment() {
  vercel_get "/v6/deployments?projectId=${encoded_project}&target=production&sha=${COMMIT_SHA}&limit=5&" \
    "$temporary_directory/deployments.json" || return 2
  jq -r --arg sha "$COMMIT_SHA" \
    '[.deployments[] | select(.meta.githubCommitSha == $sha)] | first | if . == null then "" else .uid end' \
    "$temporary_directory/deployments.json"
}

deployment_state() {
  vercel_get "/v13/deployments/${1}?" "$temporary_directory/deployment-state.json" || return 2
  jq -r '.readyState // .state // ""' "$temporary_directory/deployment-state.json"
}

served_commit() {
  vercel_get "/v13/deployments/${PRODUCTION_DOMAIN}?" "$temporary_directory/served.json" || return 2
  jq -r '"\(.meta.githubCommitSha // "unknown") \(.id // "unknown")"' "$temporary_directory/served.json"
}

start_deployment() {
  jq -cn \
    --arg project "$VERCEL_PROJECT_ID" \
    --arg sha "$COMMIT_SHA" \
    '{name: "customermates", project: $project, target: "production",
      gitSource: {type: "github", org: "customermates", repo: "customermates", ref: "main", sha: $sha},
      meta: {action: "production", trigger: "production-deploy-check"}}' \
    >"$temporary_directory/request.json"

  local status
  status="$(curl --silent --show-error --max-time 60 \
    --request POST \
    --header "Authorization: Bearer ${VERCEL_TOKEN}" \
    --header "Content-Type: application/json" \
    --data @"$temporary_directory/request.json" \
    --output "$temporary_directory/deployment.json" \
    --write-out '%{http_code}' \
    "https://api.vercel.com/v13/deployments?teamId=${encoded_team}")"
  if [[ "$status" != "200" ]]; then
    echo "Vercel returned HTTP $status while starting the production build of $COMMIT_SHA." >&2
    jq -r '.error.message // empty' "$temporary_directory/deployment.json" >&2 || true
    return 1
  fi
  echo "::warning::Vercel did not deploy $COMMIT_SHA on its own; started $(jq -r '.id' "$temporary_directory/deployment.json") ($(jq -r '.url' "$temporary_directory/deployment.json"))." >&2
  jq -r '.id' "$temporary_directory/deployment.json"
}

deadline=$((SECONDS + WAIT_SECONDS))
deployment=""
listed=false
while true; do
  if deployment="$(existing_deployment)"; then listed=true; else deployment="" listed=false; fi
  if [[ -n "$deployment" ]]; then break; fi
  if ((SECONDS >= deadline)); then break; fi
  sleep "$POLL_SECONDS"
done

if [[ -z "$deployment" && "$listed" != true ]]; then
  echo "::error::Could not list the production deployments of $COMMIT_SHA; starting none." >&2
  exit 1
fi
if [[ -z "$deployment" ]]; then
  echo "No production deployment of $COMMIT_SHA after ${WAIT_SECONDS}s; starting one."
  deployment="$(start_deployment)"
fi
echo "Production deployment of $COMMIT_SHA: $deployment."

deadline=$((SECONDS + BUILD_WAIT_SECONDS))
while true; do
  state="$(deployment_state "$deployment")" || state="unreadable"
  case "$state" in
    READY) break ;;
    ERROR | CANCELED | DELETED)
      echo "::error::The production deployment $deployment of $COMMIT_SHA ended $state; production still serves $(served_commit). Read its build log on Vercel." >&2
      exit 1
      ;;
  esac
  if ((SECONDS >= deadline)); then
    echo "::error::The production deployment $deployment of $COMMIT_SHA was still ${state:-unknown} after ${BUILD_WAIT_SECONDS}s." >&2
    exit 1
  fi
  sleep "$POLL_SECONDS"
done
echo "Production deployment $deployment is READY."

deadline=$((SECONDS + ALIAS_WAIT_SECONDS))
while true; do
  read -r served_sha served_id <<<"$(served_commit || echo "unreadable unreadable")"
  if [[ "$served_sha" == "$COMMIT_SHA" ]]; then
    echo "$PRODUCTION_DOMAIN serves $COMMIT_SHA ($served_id)."
    exit 0
  fi
  if ((SECONDS >= deadline)); then
    echo "::error::$PRODUCTION_DOMAIN still serves $served_sha ($served_id), not $COMMIT_SHA, ${ALIAS_WAIT_SECONDS}s after $deployment was READY." >&2
    exit 1
  fi
  sleep "$POLL_SECONDS"
done
