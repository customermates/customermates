import { execFile } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

type RepositoryHistory = { root: string; shallowCommits: Set<string>; committedFiles: Set<string> };

async function readRepositoryHistory(cwd: string): Promise<RepositoryHistory | null> {
  try {
    const { stdout } = await execFileAsync("git", ["rev-parse", "--show-toplevel", "--git-path", "shallow"], { cwd });
    const [root, shallowPath] = stdout.trim().split("\n");

    if (!root || !shallowPath) return null;

    const { stdout: files } = await execFileAsync("git", ["ls-tree", "-r", "-z", "--name-only", "HEAD"], {
      cwd: root,
    });

    let shallow = "";

    try {
      shallow = await readFile(path.resolve(cwd, shallowPath), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
    }

    return {
      root,
      shallowCommits: new Set(shallow.split(/\s+/).filter(Boolean)),
      committedFiles: new Set(files.split("\0").filter(Boolean)),
    };
  } catch {
    return null;
  }
}

export const MIN_CHANGED_WORDS = 10;

const COMMIT_MARKER = "\u0001";

type FileCommit = { commit: string; date: string; changedWords: number };

export function changedWordsOfPatch(patch: string): number {
  let inHunk = false;
  let words = 0;

  for (const line of patch.split("\n")) {
    if (line.startsWith("@@")) {
      inHunk = true;
      continue;
    }
    if (!inHunk || (!line.startsWith("+") && !line.startsWith("-"))) continue;
    words += line.slice(1).split(/\s+/u).filter(Boolean).length;
  }

  return words;
}

export function parseFileHistory(output: string): FileCommit[] {
  return output
    .split(COMMIT_MARKER)
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const newline = chunk.indexOf("\n");
      const [commit = "", date = ""] = (newline === -1 ? chunk : chunk.slice(0, newline)).trim().split(" ");

      return { commit, date, changedWords: newline === -1 ? 0 : changedWordsOfPatch(chunk.slice(newline + 1)) };
    })
    .filter((entry) => entry.commit && entry.date);
}

export function createGitLastModifiedResolver(
  cwd = process.cwd(),
  { minChangedWords = MIN_CHANGED_WORDS }: { minChangedWords?: number } = {},
): (filePath: string) => Promise<Date | null> {
  let repositoryHistory: Promise<RepositoryHistory | null> | undefined;
  const resolved = new Map<string, Promise<Date | null>>();

  return (filePath) => {
    const key = path.resolve(cwd, filePath);
    const known = resolved.get(key);
    if (known) return known;

    const date = resolveContentDate(filePath);
    resolved.set(key, date);

    return date;
  };

  async function resolveContentDate(filePath: string): Promise<Date | null> {
    repositoryHistory ??= readRepositoryHistory(cwd);
    const repository = await repositoryHistory;

    if (!repository) return null;

    try {
      const absolutePath = await realpath(path.resolve(cwd, filePath));
      const relativePath = path.relative(repository.root, absolutePath);

      if (
        !relativePath ||
        relativePath === ".." ||
        relativePath.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativePath)
      )
        return null;

      if (!repository.committedFiles.has(relativePath.split(path.sep).join("/"))) return null;

      const { stdout } = await execFileAsync(
        "git",
        [
          "--literal-pathspecs",
          "log",
          `--format=${COMMIT_MARKER}%H %aI`,
          "--word-diff=porcelain",
          "--unified=0",
          "-p",
          "--",
          relativePath,
        ],
        { cwd: repository.root, env: { ...process.env, GIT_NO_LAZY_FETCH: "1" }, maxBuffer: 64 * 1024 * 1024 },
      );

      for (const entry of parseFileHistory(stdout)) {
        if (repository.shallowCommits.has(entry.commit)) return null;
        if (entry.changedWords <= minChangedWords) continue;

        const date = new Date(entry.date);

        return Number.isNaN(date.getTime()) ? null : date;
      }

      return null;
    } catch {
      return null;
    }
  }
}
