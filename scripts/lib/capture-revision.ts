import { execFileSync } from "node:child_process";

function git(args: string[]): string {
  return execFileSync("git", args, { cwd: process.cwd(), encoding: "utf8" }).trim();
}

// The commit the captures show, recorded beside them. An exported copy has no Git, so --revision names the commit there.
export function captureRevision({ allowDirty, revision }: { allowDirty: boolean; revision: string }): string {
  if (revision) return revision;

  const dirty = git(["status", "--porcelain", "--untracked-files=no"]) !== "";
  if (dirty && !allowDirty) throw new Error("Commit or stash tracked changes before capturing (or pass --allow-dirty)");
  return `${git(["rev-parse", "--short=9", "HEAD"])}${dirty ? "-dirty" : ""}`;
}
