import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Finding } from "./rules/finding";
import { REPO_ROOT } from "./walk";

export const OPEN_PLACES_FOLDER = "tests/conventions/open-places";

/** How many places of each file still break a rule that came later than the code. */
export type OpenPlaces = Readonly<Record<string, number>>;

const RECORDS = process.env.RECORD_OPEN_PLACES === "1";
const HOW_TO_RECORD =
  "A new place has to go. When there are fewer places or a file moved, write the list again: " +
  "RECORD_OPEN_PLACES=1 npx vitest run --project node <this test>";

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
  return changes.length > 0 ? [...changes, HOW_TO_RECORD] : [];
}

const totalOf = (list: string) =>
  Object.values(JSON.parse(list) as OpenPlaces).reduce((total, count) => total + count, 0);

/** A list may name other files than before, because files move, but never more places. */
export function longerThanBefore(name: string, list: string, before: string | undefined): string[] {
  if (before === undefined || totalOf(list) <= totalOf(before)) return [];
  return [`${name}: ${totalOf(list)} places, ${totalOf(before)} before this change`];
}

/** What a rule finds beside the places its list names, and what the list names beside what is there. */
export function openPlaces(rule: string, findings: readonly Finding[]): string[] {
  const list = join(REPO_ROOT, OPEN_PLACES_FOLDER, `${rule}.json`);
  if (RECORDS) writeFileSync(list, `${JSON.stringify(countPlaces(findings), null, 2)}\n`);
  return changedPlaces(findings, JSON.parse(readFileSync(list, "utf8")) as OpenPlaces);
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
