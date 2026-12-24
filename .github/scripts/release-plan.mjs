import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const RELEASE_TYPES = new Set(["feat", "fix", "perf"]);
const TAG_PATTERN = /^v(\d+)\.(\d+)\.(\d+)$/;
const HEADER = /^(?<type>[a-z]+)(?:\((?<scope>[^)]*)\))?(?<bang>!)?: (?<summary>.+?)(?: \(#(?<pr>\d+)\))?$/;
const BREAKING = /^BREAKING[ -]CHANGE:/m;

// GitHub merges the private fork of a security advisory under this title, and no check of this repository runs before
// that. A merge commit has the title of its pull request in the body; the body of a squash merge is empty or holds the
// messages of its commits.
const ADVISORY_MERGE = "Merge commit from fork";
const ADVISORY_SUMMARY = "fix a vulnerability, see the security advisories of this repository";

// Same list as the daily SEO merge in ops (bin/seo-merge-daily): a merge that changes only these files is content.
const CONTENT_FOLDERS = [
  "blog-posts",
  "compare-pages",
  "feature-pages",
  "for-pages",
  "docs",
  "about",
  "affiliate",
  "api-overview",
  "automation",
  "blog",
  "compare",
  "contact",
  "features",
  "features-all",
  "for",
  "help-and-feedback",
  "homepage",
];
const CONTENT_PATTERNS = [
  ...CONTENT_FOLDERS.map((folder) => new RegExp(`^content/${folder}/.*\\.mdx$`)),
  /^content\/docs\/.*\/mcp-catalog-summaries\.json$/,
  /^public\/downloads\/claude-skills\/.*\/SKILL\.md$/,
];
const NEVER_TOP = new Set([
  "app",
  "components",
  "core",
  "features",
  "prisma",
  "scripts",
  "config",
  "routes",
  "schema",
  "pricing",
  "legal",
  "auth",
]);
const NEVER_FOLDER = new Set(["pricing", "legal", "auth"]);

export function isContent(path) {
  const parts = path.split("/");
  if (NEVER_TOP.has(parts[0]) || parts.slice(0, -1).some((part) => NEVER_FOLDER.has(part))) return false;
  return CONTENT_PATTERNS.some((pattern) => pattern.test(path));
}

export function parseVersion(tag) {
  const match = TAG_PATTERN.exec(tag);
  return match ? match.slice(1, 4).map(Number) : null;
}

export function bumpVersion([major, minor, patch], level) {
  if (level === "major") return [major + 1, 0, 0];
  if (level === "minor") return [major, minor + 1, 0];
  return [major, minor, patch + 1];
}

export function reportedBy(text = "") {
  return [...text.matchAll(/^\s*Reported-by:\s*(.+?)\s*$/gim)].map((match) => match[1]);
}

// Always a fix under Security, whatever the body says. A pull request number in it belongs to the private fork.
function classifyAdvisoryMerge(body) {
  const { type, bang, summary } = HEADER.exec(body.split("\n", 1)[0].trim())?.groups ?? {};
  return {
    release: true,
    level: bang || BREAKING.test(body) ? "major" : "patch",
    type: "fix",
    summary: RELEASE_TYPES.has(type) ? summary : ADVISORY_SUMMARY,
    pr: null,
    security: true,
    reporters: [...new Set(reportedBy(body))],
  };
}

export function classify({ subject, body = "", prBody = "", files = [] }) {
  if (subject.trim() === ADVISORY_MERGE) return classifyAdvisoryMerge(body);
  const header = HEADER.exec(subject.trim());
  if (!header) return { release: false, reason: "not a conventional header" };
  const { type, scope, bang, summary, pr } = header.groups;
  if (!RELEASE_TYPES.has(type)) return { release: false, reason: `type ${type}` };
  if (scope === "seo") return { release: false, reason: "scope seo" };
  if (files.length > 0 && files.every(isContent)) return { release: false, reason: "content only" };
  const breaking = Boolean(bang) || BREAKING.test(body) || BREAKING.test(prBody);
  const level = breaking ? "major" : type === "feat" ? "minor" : "patch";
  const reporters = [...new Set([...reportedBy(body), ...reportedBy(prBody)])];
  return {
    release: true,
    level,
    type,
    summary,
    pr: pr ? Number(pr) : null,
    security: reporters.length > 0,
    reporters,
  };
}

const LEVELS = ["patch", "minor", "major"];

export function planRelease({ previousTag, fallbackVersion, commits, repository }) {
  const changes = commits.map(classify).filter((change) => change.release);
  if (changes.length === 0) return { release: false };
  const level = changes.map((change) => change.level).reduce((a, b) => (LEVELS.indexOf(b) > LEVELS.indexOf(a) ? b : a));
  const base = (previousTag && parseVersion(previousTag)) || parseVersion(`v${fallbackVersion}`);
  if (!base) throw new Error(`No release version to start from (tag ${previousTag}, package ${fallbackVersion})`);
  const version = bumpVersion(base, level).join(".");
  const tag = `v${version}`;
  return { release: true, version, tag, notes: releaseNotes({ tag, previousTag, changes, repository }) };
}

// The version an image built from HEAD carries: the tag on HEAD, else the release HEAD is about to get, else the last
// release. A main push builds its image while the release job may still be creating the tag, so both give one answer.
export function imageVersion({ previousTag, headTagged, fallbackVersion, plan }) {
  if (headTagged && previousTag) return previousTag.slice(1);
  if (plan.release) return plan.version;
  return previousTag ? previousTag.slice(1) : fallbackVersion;
}

function line(change) {
  const reference = change.pr ? ` (#${change.pr})` : "";
  const credit = change.reporters.length ? `. Reported by ${change.reporters.join(", ")}.` : "";
  return `- ${change.summary}${reference}${credit}`;
}

export function releaseNotes({ tag, previousTag, changes, repository }) {
  const security = changes.filter((change) => change.security);
  const rest = changes.filter((change) => !change.security);
  const sections = [
    ["Security", security],
    ["Features", rest.filter((change) => change.type === "feat")],
    ["Fixes", rest.filter((change) => change.type !== "feat")],
  ].filter(([, list]) => list.length > 0);
  const body = sections.map(([title, list]) => `## ${title}\n\n${list.map(line).join("\n")}`).join("\n\n");
  const compare =
    previousTag && repository
      ? `\n\n**Full changelog:** https://github.com/${repository}/compare/${previousTag}...${tag}`
      : "";
  return `${body}${compare}\n`;
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function pullRequestBody(repository, number) {
  if (!number || !repository) return "";
  try {
    return execFileSync("gh", ["api", `repos/${repository}/pulls/${number}`, "--jq", '.body // ""'], {
      encoding: "utf8",
    });
  } catch {
    return "";
  }
}

function readCommits(range, repository) {
  const shas = git("rev-list", "--first-parent", "--reverse", range).split("\n").filter(Boolean);
  return shas.map((sha) => {
    const subject = git("log", "-1", "--format=%s", sha);
    const body = git("log", "-1", "--format=%b", sha);
    const files = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha).split("\n").filter(Boolean);
    const header = HEADER.exec(subject)?.groups;
    const prBody = header && RELEASE_TYPES.has(header.type) ? pullRequestBody(repository, header.pr) : "";
    return { sha, subject, body, files, prBody };
  });
}

function previousReleaseTag() {
  try {
    return git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*.[0-9]*.[0-9]*", "HEAD");
  } catch {
    return null;
  }
}

function main() {
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const previousTag = previousReleaseTag();
  if (previousTag && git("rev-list", "-n", "1", previousTag) === git("rev-parse", "HEAD")) {
    console.log(`HEAD is already released as ${previousTag}`);
    return;
  }
  const { version: fallbackVersion } = JSON.parse(git("show", "HEAD:package.json"));
  const commits = readCommits(previousTag ? `${previousTag}..HEAD` : "HEAD^!", repository);
  const plan = planRelease({ previousTag, fallbackVersion, commits, repository });
  const output = process.env.GITHUB_OUTPUT;
  if (!plan.release) {
    console.log(`No product change since ${previousTag ?? "the first commit"}; no release.`);
    if (output) appendFileSync(output, "release=false\n");
    return;
  }
  const notesFile = process.argv[3] ?? "release-notes.md";
  writeFileSync(notesFile, plan.notes);
  console.log(`Release ${plan.tag} (previous ${previousTag ?? "none"})\n\n${plan.notes}`);
  if (output) appendFileSync(output, `release=true\ntag=${plan.tag}\nversion=${plan.version}\nnotes=${notesFile}\n`);
}

function printImageVersion() {
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const previousTag = previousReleaseTag();
  const { version: fallbackVersion } = JSON.parse(git("show", "HEAD:package.json"));
  const headTagged = Boolean(previousTag) && git("rev-list", "-n", "1", previousTag) === git("rev-parse", "HEAD");
  const plan = headTagged
    ? { release: false }
    : planRelease({
        previousTag,
        fallbackVersion,
        commits: readCommits(previousTag ? `${previousTag}..HEAD` : "HEAD^!", repository),
        repository,
      });
  console.log(imageVersion({ previousTag, headTagged, fallbackVersion, plan }));
}

const invokedDirectly = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (invokedDirectly && process.argv[2] === "--plan") main();
if (invokedDirectly && process.argv[2] === "--image-version") printImageVersion();
