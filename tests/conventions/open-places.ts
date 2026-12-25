import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { expect } from "vitest";

import { type Finding, problemsOf } from "./rules/finding";
import { isPublicFile } from "./scan-directories";
import { REPO_ROOT } from "./walk";

export const OPEN_PLACES_FOLDER = "tests/conventions/open-places";

/** How many places of each file still break a rule that came later than the code. */
export type OpenPlaces = Readonly<Record<string, number>>;

const RECORDS = process.env.RECORD_OPEN_PLACES === "1";

function howToRecord(): string {
  const test = relative(REPO_ROOT, expect.getState().testPath ?? "").split(sep);
  return (
    "A new place has to go. When there are fewer places, a file moved or two branches came together, write the list " +
    `again: RECORD_OPEN_PLACES=1 npx vitest run --project node ${test.join("/")}`
  );
}

export function countPlaces(findings: readonly Finding[]): OpenPlaces {
  const counts = new Map<string, number>();
  for (const { place } of findings) counts.set(place, (counts.get(place) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([left], [right]) => (left < right ? -1 : 1)));
}

export function changedPlaces(findings: readonly Finding[], listed: OpenPlaces): string[] {
  const today = countPlaces(findings);
  const changes = [...new Set([...Object.keys(today), ...Object.keys(listed)])].flatMap((file) => {
    const [now, before] = [today[file] ?? 0, listed[file] ?? 0];
    if (now === before) return [];
    const problems = now > before ? findings.filter(({ place }) => place === file).map(({ problem }) => problem) : [];
    return [`${file}: ${now} places, the list names ${before}`, ...problems];
  });
  return changes.length > 0 ? [...changes, howToRecord()] : [];
}

/**
 * The files for which a list names more places than before this change. Files that no longer exist leave theirs to
 * others, because that is where they moved, together or apart. A repair in a file that is still there pays for nothing.
 */
export function risenPlaces(
  name: string,
  list: string,
  before: string | undefined,
  exists: (file: string) => boolean,
): string[] {
  if (before === undefined) return [];
  const [today, listed] = [JSON.parse(list) as OpenPlaces, JSON.parse(before) as OpenPlaces];
  let moved = Object.keys(listed)
    .filter((file) => !exists(file))
    .reduce((sum, file) => sum + listed[file], 0);
  return Object.keys(today)
    .map((file) => ({ file, now: today[file], then: listed[file] ?? 0 }))
    .filter(({ now, then }) => now > then)
    .sort((left, right) => right.now - right.then - (left.now - left.then))
    .filter(({ now, then }) => {
      if (now - then > moved) return true;
      moved -= now - then;
      return false;
    })
    .map(
      ({ file, now, then }) =>
        `${name}: ${file} has ${now} places, ${then} before this change. ` +
        "Repair the new ones: only a file that is gone leaves its places to others",
    );
}

/** What a rule finds beside the places its list names, and what the list names beside what is there. */
export function openPlaces(rule: string, findings: readonly Finding[]): string[] {
  const list = join(REPO_ROOT, OPEN_PLACES_FOLDER, `${rule}.json`);
  if (RECORDS) writeFileSync(list, `${JSON.stringify(countPlaces(findings), null, 2)}\n`);
  return changedPlaces(findings, JSON.parse(readFileSync(list, "utf8")) as OpenPlaces);
}

/** For a rule that the app keeps already: the list names public pages, and every place in the app is reported. */
export function openPlacesOfPublicPages(rule: string, findings: readonly Finding[]): string[] {
  const inTheApp = findings.filter(({ place }) => !isPublicFile(place));
  const onPublicPages = findings.filter(({ place }) => isPublicFile(place));
  return [...problemsOf(inTheApp), ...openPlaces(rule, onPublicPages)];
}

/** What a rule finds in files that have no exception with a reason, and the exceptions that match nothing any more. */
export function outsideExceptions(
  findings: readonly Finding[],
  exceptions: Readonly<Record<string, string>>,
): string[] {
  const places = new Set(findings.map(({ place }) => place));
  return [
    ...findings.filter(({ place }) => !(place in exceptions)).map(({ problem }) => problem),
    ...Object.keys(exceptions)
      .filter((file) => !places.has(file))
      .map((file) => `${file}: the exception matches nothing any more, take it out`),
  ];
}
