import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const script = join(root, "scripts/ensure-production-deploy.sh");
const directories: string[] = [];
const SHA = "b".repeat(40);
const OLD_SHA = "a".repeat(40);

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true });
});

type Responses = {
  // Each GET of a kind answers the next entry; the last one repeats.
  lists: object[][];
  states?: string[];
  served?: string[];
  createStatus?: string;
  // HTTP status per GET of a kind; anything but 200 answers a body that is not JSON, as a proxy error page would.
  listStatus?: string[];
  stateStatus?: string[];
};

// A stand-in for curl that answers the three Vercel reads (deployment list, one deployment, the production domain) and
// the create request from fixtures, and logs every call.
function run(env: Record<string, string>, responses: Responses) {
  const {
    lists,
    states = ["READY"],
    served = [SHA],
    createStatus = "200",
    listStatus = [],
    stateStatus = [],
  } = responses;
  const directory = mkdtempSync(join(tmpdir(), "customermates-production-deploy-test-"));
  directories.push(directory);
  const log = join(directory, "curl.log");
  writeFileSync(log, "");
  const kinds = {
    list: lists.map((deployments, index) => ({ status: listStatus[index] ?? "200", body: { deployments } })),
    state: states.map((readyState, index) => ({ status: stateStatus[index] ?? "200", body: { readyState } })),
    served: served.map((sha) => ({
      status: "200",
      body: { id: `dpl_served_${sha.slice(0, 4)}`, meta: { githubCommitSha: sha } },
    })),
  };
  for (const [kind, entries] of Object.entries(kinds)) {
    writeFileSync(join(directory, `${kind}-count`), "0");
    entries.forEach((entry, index) => {
      writeFileSync(
        join(directory, `${kind}-${index}.json`),
        entry.status === "200" ? JSON.stringify(entry.body) : "<html>upstream error</html>",
      );
      writeFileSync(join(directory, `${kind}-${index}.status`), entry.status);
    });
  }
  writeFileSync(
    join(directory, "created.json"),
    JSON.stringify({ id: "dpl_new", url: "customermates-new.vercel.app" }),
  );
  writeFileSync(
    join(directory, "curl"),
    `#!/usr/bin/env bash
set -euo pipefail
dir=${JSON.stringify(directory)}
output="/dev/null"; data=""; url=""; method="GET"
while (( $# )); do
  case "$1" in
    --output) output="$2"; shift 2 ;;
    --data) data="$2"; shift 2 ;;
    --request) method="$2"; shift 2 ;;
    --header|--max-time|--write-out) shift 2 ;;
    --silent|--show-error) shift ;;
    *) url="$1"; shift ;;
  esac
done
if [[ "$method" == "GET" ]]; then
  case "$url" in
    */v6/deployments\\?*) kind=list; last=${lists.length - 1} ;;
    */v13/deployments/dpl_*) kind=state; last=${states.length - 1} ;;
    *) kind=served; last=${served.length - 1} ;;
  esac
  count=$(cat "$dir/$kind-count"); index=$(( count < last ? count : last )); echo $((count + 1)) > "$dir/$kind-count"
  printf 'GET %s\\n' "$url" >> "$dir/curl.log"
  cp "$dir/$kind-$index.json" "$output"; cat "$dir/$kind-$index.status"
else
  printf 'POST %s %s\\n' "$url" "$(cat "\${data#@}")" >> "$dir/curl.log"
  cp "$dir/created.json" "$output"; printf '%s' ${JSON.stringify(createStatus)}
fi
`,
  );
  chmodSync(join(directory, "curl"), 0o755);
  writeFileSync(join(directory, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(directory, "sleep"), 0o755);
  const result = spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${directory}:${process.env.PATH ?? ""}`,
      VERCEL_PROJECT_ID: "prj_test",
      VERCEL_TEAM_ID: "team_test",
      VERCEL_TOKEN: "token",
      COMMIT_SHA: SHA,
      WAIT_SECONDS: "0",
      BUILD_WAIT_SECONDS: "600",
      ALIAS_WAIT_SECONDS: "600",
      POLL_SECONDS: "0",
      ...env,
    },
  });
  const calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  return { ...result, calls, posts: calls.filter((call) => call.startsWith("POST")) };
}

const deployment = (sha: string, state = "BUILDING") => ({ uid: "dpl_vercel", state, meta: { githubCommitSha: sha } });

describe("production deploy check", () => {
  it("passes once Vercel's own deployment of the pushed commit is READY and the domain serves it", () => {
    const result = run({}, { lists: [[deployment(SHA)]], states: ["BUILDING", "BUILDING", "READY"] });
    expect(result.status).toBe(0);
    expect(result.posts).toHaveLength(0);
    expect(result.calls).toEqual([
      `GET https://api.vercel.com/v6/deployments?projectId=prj_test&target=production&sha=${SHA}&limit=5&teamId=team_test`,
      "GET https://api.vercel.com/v13/deployments/dpl_vercel?teamId=team_test",
      "GET https://api.vercel.com/v13/deployments/dpl_vercel?teamId=team_test",
      "GET https://api.vercel.com/v13/deployments/dpl_vercel?teamId=team_test",
      "GET https://api.vercel.com/v13/deployments/customermates.com?teamId=team_test",
    ]);
    expect(result.stdout).toContain(`customermates.com serves ${SHA}`);
  });

  it("fails when the build of the pushed commit ends in ERROR, names what production still serves, and builds nothing", () => {
    const result = run({}, { lists: [[deployment(SHA)]], states: ["BUILDING", "ERROR"], served: [OLD_SHA] });
    expect(result.status).toBe(1);
    expect(result.posts).toHaveLength(0);
    expect(result.stderr).toContain(`::error::The production deployment dpl_vercel of ${SHA} ended ERROR`);
    expect(result.stderr).toContain(`production still serves ${OLD_SHA}`);
  });

  it("fails on a cancelled build", () => {
    const result = run({}, { lists: [[deployment(SHA)]], states: ["CANCELED"] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("ended CANCELED");
  });

  it("fails when the build has not ended within the build wait", () => {
    const result = run({ BUILD_WAIT_SECONDS: "0" }, { lists: [[deployment(SHA)]], states: ["BUILDING"] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("was still BUILDING after 0s");
  });

  it("rides out a failed status read during the build wait", () => {
    const result = run(
      {},
      { lists: [[deployment(SHA)]], states: ["BUILDING", "BUILDING", "READY"], stateStatus: ["200", "502", "200"] },
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("HTTP 502");
  });

  it("rides out a failed list read while waiting for Vercel to start", () => {
    const result = run(
      { WAIT_SECONDS: "600" },
      { lists: [[], [], [deployment(SHA)]], listStatus: ["200", "503", "200"] },
    );
    expect(result.status).toBe(0);
    expect(result.posts).toHaveLength(0);
    expect(result.stderr).toContain("HTTP 503");
  });

  it("starts no build when the last list read failed, so an API outage never doubles a build", () => {
    const result = run({}, { lists: [[]], listStatus: ["503"] });
    expect(result.status).toBe(1);
    expect(result.posts).toHaveLength(0);
    expect(result.stderr).toContain("Could not list the production deployments");
  });

  it("fails when the deployment is READY but the production domain keeps serving another commit", () => {
    const result = run({ ALIAS_WAIT_SECONDS: "0" }, { lists: [[deployment(SHA)]], served: [OLD_SHA] });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`customermates.com still serves ${OLD_SHA}`);
  });

  it("waits for the domain to switch to the READY deployment", () => {
    const result = run({}, { lists: [[deployment(SHA)]], served: [OLD_SHA, OLD_SHA, SHA] });
    expect(result.status).toBe(0);
    expect(result.calls.filter((call) => call.includes("/customermates.com?"))).toHaveLength(3);
  });

  it("keeps waiting while Vercel has not started yet and stops once it has", () => {
    const result = run({ WAIT_SECONDS: "600" }, { lists: [[], [], [deployment(SHA, "READY")]] });
    expect(result.status).toBe(0);
    expect(result.posts).toHaveLength(0);
    expect(result.calls.filter((call) => call.includes("/v6/deployments?"))).toHaveLength(3);
  });

  it("starts a production build of exactly the pushed commit when none appears, then waits for that build", () => {
    const result = run({}, { lists: [[deployment("c".repeat(40))]] });
    expect(result.status).toBe(0);
    expect(result.posts).toHaveLength(1);
    const [, url, ...body] = result.posts[0].split(" ");
    expect(url).toBe("https://api.vercel.com/v13/deployments?teamId=team_test");
    expect(JSON.parse(body.join(" "))).toMatchObject({
      project: "prj_test",
      target: "production",
      gitSource: { type: "github", org: "customermates", repo: "customermates", ref: "main", sha: SHA },
    });
    expect(result.stderr).toContain("started dpl_new");
    expect(result.calls).toContain("GET https://api.vercel.com/v13/deployments/dpl_new?teamId=team_test");
  });

  it("fails loudly when Vercel refuses the build", () => {
    const result = run({}, { lists: [[]], createStatus: "403" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HTTP 403");
  });

  it("refuses a malformed commit or domain without calling Vercel", () => {
    expect(run({ COMMIT_SHA: "abc" }, { lists: [[]] })).toMatchObject({ status: 1, calls: [] });
    expect(run({ PRODUCTION_DOMAIN: "evil.com/x?" }, { lists: [[]] })).toMatchObject({ status: 1, calls: [] });
  });
});
