import { execFileSync } from "node:child_process";

/**
 * Runs the GitHub CLI and returns its stdout; a failed command throws with gh's stderr on the error.
 * @param {string[]} args
 * @returns {string}
 */
export function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
