import { execFileSync } from "node:child_process";

/**
 * Runs the GitHub CLI and returns its stdout; a failed command throws with gh's stderr on the error. The duration
 * refresh reaches GitHub only through this module, so its tests can put a stand-in next to a copied script.
 * @param {string[]} args
 * @returns {string}
 */
export function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
