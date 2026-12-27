#!/usr/bin/env bash
set -euo pipefail

# Migrations need a direct (session-mode) connection: the advisory lock Prisma takes
# is session-scoped and does not survive a transaction pooler, which times out as
# P1002. DIRECT_URL is the provider-neutral override; when it is not set explicitly,
# fall back to the unpooled URL the Neon integration provisions. The application
# config (prisma.config.ts) stays provider-neutral - this shim exists only here.
if [[ -z "${DIRECT_URL:-}" && -n "${DATABASE_URL_UNPOOLED:-}" ]]; then
  export DIRECT_URL="$DATABASE_URL_UNPOOLED"
fi

if [[ "${VERCEL_ENV:-}" == "preview" && "${VERCEL_TARGET_ENV:-}" == "demo" && "${APP_MODE:-}" == "demo" ]]; then
  # `prisma migrate reset` drops the schema BEFORE it reapplies migrations, and it
  # takes the advisory lock only in the reapply step. Over a pooled endpoint that
  # lock times out (P1002) after the drop has already run - which is exactly how the
  # Demo environment went down on 2026-07-20, leaving a database with no tables.
  # Fail closed while the database is still intact rather than reset over a pooler.
  if [[ -z "${DIRECT_URL:-}" ]]; then
    echo "ERROR: no direct database endpoint on the Demo environment." >&2
    echo "Neither DIRECT_URL nor DATABASE_URL_UNPOOLED is set, so the reset would run" >&2
    echo "over the pooled endpoint, where the migration advisory lock times out (P1002)" >&2
    echo "after the schema drop. Set DIRECT_URL or restore the Neon integration." >&2
    exit 1
  fi

  npx --no-install prisma migrate reset --force
  npx --no-install tsx prisma/seed.ts
else
  if [[ -z "${DIRECT_URL:-}" ]]; then
    echo "WARNING: no direct database endpoint (DIRECT_URL / DATABASE_URL_UNPOOLED);" >&2
    echo "migrating over the DATABASE_URL endpoint. If that is a transaction pooler," >&2
    echo "the advisory lock this takes can time out (P1002)." >&2
  fi
  if [[ "${VERCEL_ENV:-}" == "preview" ]]; then
    # A branch that amends its own unreleased migration leaves the preview database with a migration recorded as
    # failed, and every later preview build then stops at P3009. The preview database holds seed data only, so in
    # exactly that case it is rebuilt from scratch, over the direct endpoint for the reason given above. Any other
    # migration error fails the build. Production never takes this path, and neither does a custom environment,
    # which also reports VERCEL_ENV=preview but may hold real data: only the standard preview target is rebuilt.
    migrate_log="$(mktemp)"
    if ! npx --no-install prisma migrate deploy 2>&1 | tee "$migrate_log"; then
      if grep -q "P3009" "$migrate_log" && [[ "${VERCEL_TARGET_ENV:-}" == "preview" && -n "${DIRECT_URL:-}" ]]; then
        echo "Preview database has a failed migration on record (P3009); rebuilding it from the migrations."
        npx --no-install prisma migrate reset --force
      else
        exit 1
      fi
    fi
    npx --no-install tsx prisma/seed.ts
  else
    npx --no-install prisma migrate deploy
  fi
fi
# fumadocs' lastModified() plugin derives content dates from Git history. Blog posts use
# the latest of that proven change and their declared publication/update dates, and
# core/fumadocs/git-last-modified.ts omits every date the available history cannot prove.
# Vercel checks out only the last 10 commits and leaves no usable remote, so a bare
# `git fetch --unshallow` exits 0 and the clone stays shallow. Fetch the checked-out commit's
# history from the repository URL instead, without file contents, and judge the result by the
# shallow flag rather than the exit status. The resolver dates a page by the newest commit that
# changed more than a few words of it, so it diffs the old versions of content/ files: those
# blobs (about 40 MB, the full history with every asset is over 1 GB) come in one batched fetch
# right after, and the resolver never fetches a missing blob itself (GIT_NO_LAZY_FETCH).
# A failed or slow fetch costs content dates, never the deployment.
shallow="$(git rev-parse --is-shallow-repository 2>&1 || true)"
if [[ "$shallow" != "false" ]]; then
  repo_url=""
  if [[ "${VERCEL_GIT_PROVIDER:-}" == "github" && -n "${VERCEL_GIT_REPO_OWNER:-}" && -n "${VERCEL_GIT_REPO_SLUG:-}" ]]; then
    repo_url="https://github.com/${VERCEL_GIT_REPO_OWNER}/${VERCEL_GIT_REPO_SLUG}.git"
    GIT_TERMINAL_PROMPT=0 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch --quiet --no-tags --unshallow --filter=blob:none \
      "$repo_url" "$(git rev-parse HEAD)" || true
  fi
  if [[ "$(git rev-parse --is-shallow-repository 2>/dev/null)" == "false" ]]; then
    echo "Deepened the Git clone to $(git rev-list --count HEAD) commits for content dates."
    if [[ -n "$repo_url" ]]; then
      git rev-list --objects --missing=print HEAD -- content | sed -n 's/^?//p' |
        GIT_TERMINAL_PROMPT=0 git -c fetch.negotiationAlgorithm=noop -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 \
          fetch --quiet --no-tags --no-write-fetch-head --filter=blob:none --stdin "$repo_url" ||
        echo "WARNING: could not fetch the history of content/; pages without a provable content change get no date." >&2
    fi
  else
    echo "WARNING: could not deepen the Git clone (shallow: ${shallow:-unknown}, provider: ${VERCEL_GIT_PROVIDER:-unset}); content pages keep only the dates the clone can prove." >&2
  fi
fi
# next.config.ts skips the type check on Vercel (CI's typecheck job gates every merge). Without it the build is as fast
# with a 4 GiB heap as with 6 GiB and peaks about 1.2 GiB lower (measured on 4 cores and 8 GB), which leaves headroom
# on an 8 GB build machine. CI's browser build skips the type check too but keeps the 6 GiB default on its 16 GB runner.
# 2026-11-11: with four content locales the webpack compile hit the 4 GiB ceiling (heap out of memory at about 3.6 GiB
# live), so the Vercel heap is 6 GiB again; that still leaves about 2 GB of the 8 GB machine for the OS and workers.
# 2026-11-11, eight content locales: 6 GiB plus two static workers was killed at 8 GB; with one static worker and no
# webpack cache (next.config.ts) a 4.5 GiB heap builds with a 6.5 GB peak, while 4 GiB is too small for the compile.
# 2026-11-18, templates, automations and connections: the compile ran out of a 4.5 GiB heap on Vercel and on ws-test with
# the same settings; a 5 GiB heap builds with a 6.4 GB peak of the largest process (5.5 GiB: 6.5 GB), inside the 8 GB machine.
# 2026-12-21, 1,584 MDX files: the production build of ebb135301 ran out of the 5 GiB heap at the end of the compile
# (4.4 GiB live), while the same application code had built three times that day. A 5.5 GiB heap then got the build
# container killed at 8 GB (SIGKILL, 856efdcb8, 2026-12-22), although scripts/measure-build-memory.sh finished under
# an 8G cap: its peak sat at the cap, so the scope was reclaiming page cache, and Vercel's container has less to give.
# 5 GiB is the most this machine holds; the content keeps growing, so the lasting fix is the Enhanced machine.
# 2026-12-27: the compile of 8c50e8c57 ran out of the 5 GiB heap again. The project is on the Enhanced machine (8 cores,
# 16 GB) since that day, so the heap is the 9 GiB of a build anywhere else (package.json).
export NEXT_BUILD_HEAP_MB="${NEXT_BUILD_HEAP_MB:-9216}"
yarn build
