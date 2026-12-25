import { execFileSync } from "node:child_process";

import { REPO_ROOT } from "./walk";

export const REVIEW_BASE_SHA = "89f336f1978401d945ba7ba75141d2e435208a3e";

const FULL_SHA = /^[0-9a-f]{40}$/;
const MAIN_BRANCH = "origin/main";

const git = (...args: string[]) =>
  execFileSync("git", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 64 << 20,
    stdio: ["ignore", "pipe", "pipe"],
  });

function succeeds(...args: string[]) {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
}

const verifiedBases = new Set<string>();

function verifiedCommit(base: string, variable: string, check: string): string {
  if (verifiedBases.has(base)) return base;
  if (!FULL_SHA.test(base)) throw new Error(`${variable} must be a full 40-character commit sha, got "${base}"`);
  if (!succeeds("cat-file", "-e", `${base}^{commit}`))
    throw new Error(
      `The base commit ${base} is not available in this clone, so ${check} cannot be checked. ` +
        `Fetch it (git fetch origin ${base}, or check out with fetch-depth: 0) and rerun.`,
    );
  if (!succeeds("merge-base", "--is-ancestor", base, "HEAD"))
    throw new Error(`The base ${base} is not an ancestor of HEAD; supply the merge-base of this change.`);
  verifiedBases.add(base);
  return base;
}

export function reviewBaseSha(): string {
  const base = process.env.CONVENTION_REVIEW_BASE?.trim() || REVIEW_BASE_SHA;
  return verifiedCommit(base, "CONVENTION_REVIEW_BASE", "exception membership");
}

export function mergeBaseSha(): string {
  const supplied = process.env.CONVENTION_MERGE_BASE?.trim();
  if (supplied) return verifiedCommit(supplied, "CONVENTION_MERGE_BASE", "what this change adds");
  try {
    return git("merge-base", "HEAD", MAIN_BRANCH).trim();
  } catch {
    throw new Error(
      `HEAD has no merge base with ${MAIN_BRANCH} in this clone; fetch it or set CONVENTION_MERGE_BASE to the ` +
        "full sha of the commit this change branches from.",
    );
  }
}

function filesAt(commit: string, dir: string): string[] {
  return git("ls-tree", "-r", "--name-only", commit, "--", dir.replace(/\/?$/, "/")).split("\n").filter(Boolean);
}

export function listBaseFiles(dir: string): string[] {
  return filesAt(reviewBaseSha(), dir);
}

export function listMergeBaseFiles(dir: string): string[] {
  return filesAt(mergeBaseSha(), dir);
}

function sourceAt(commit: string, path: string): string | undefined {
  if (!git("ls-tree", "--name-only", commit, "--", path).trim()) return undefined;
  return git("show", `${commit}:${path}`);
}

export function readBaseSource(path: string): string | undefined {
  return sourceAt(reviewBaseSha(), path);
}

export function readMergeBaseSource(path: string): string | undefined {
  return sourceAt(mergeBaseSha(), path);
}
