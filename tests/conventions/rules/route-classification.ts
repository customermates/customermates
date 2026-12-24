import { repoFiles } from "../walk";
import type { Finding } from "./finding";

export type AppRoute = { file: string; group: string | null; route: string };

export type DeclaredRoutes = {
  publicRoutes: readonly string[];
  protectedRoutes: readonly string[];
  publicPrefixes?: readonly string[];
};

const ROUTE_FILE = /\/(?:page|route)\.(?:[jt]sx?|mdx?)$/;
const GROUP = /^\((\w[^)]*)\)$/;
const PARAMETER = /^\[(?:\.\.\.)?(\w+)\]$/;
const SEGMENT_WITHOUT_A_NAME = /^(?:@|\(\.+\)|\[\[?\.\.\.)/;
const ADDRESS_OF_A_FILE = /\.\w+$/;

const segmentsOf = (file: string) => file.split("/").slice(1, -1);

export function appRoute(file: string): AppRoute {
  const segments = segmentsOf(file);
  const address = segments
    .filter((segment) => segment !== "[locale]" && !GROUP.test(segment))
    .map((segment) => segment.replace(PARAMETER, ":$1"));
  return {
    file,
    group: segments.map((segment) => GROUP.exec(segment)?.[1]).find(Boolean) ?? null,
    route: `/${address.join("/")}`,
  };
}

export const pageRoutes = (): AppRoute[] =>
  repoFiles(["app/[locale]"], ROUTE_FILE)
    .map(appRoute)
    .filter(({ route }) => !ADDRESS_OF_A_FILE.test(route));

export function routeFindings(routes: readonly AppRoute[], declared: DeclaredRoutes): Finding[] {
  const { publicRoutes, protectedRoutes, publicPrefixes = [] } = declared;
  const lists = [...publicRoutes, ...protectedRoutes];
  const existing = new Set(routes.map(({ route }) => route));
  const found: Finding[] = [];

  for (const { file, group, route } of routes) {
    if (segmentsOf(file).some((segment) => SEGMENT_WITHOUT_A_NAME.test(segment)))
      found.push({ place: file, problem: `${file} has a segment that a list of routes cannot name` });
    else if (group === "protected" && !protectedRoutes.includes(route))
      found.push({ place: file, problem: `${file} lies in (protected), but ${route} is not declared protected` });
    else if (!lists.includes(route) && !publicPrefixes.some((prefix) => route.startsWith(prefix)))
      found.push({ place: file, problem: `${file} is declared neither public nor protected as ${route}` });
  }

  for (const route of new Set(lists)) {
    if (!existing.has(route))
      found.push({ place: route, problem: `${route} is declared, but no page has this address` });
    if (lists.indexOf(route) !== lists.lastIndexOf(route))
      found.push({ place: route, problem: `${route} is declared more than once` });
  }

  return found;
}
