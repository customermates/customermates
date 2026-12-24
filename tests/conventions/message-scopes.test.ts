import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  CONNECT_AGENT_PAGE_MESSAGES,
  ENTRY_PAGE_MESSAGES,
  PUBLIC_PAGE_MESSAGES,
  pickMessages,
} from "@/i18n/message-scopes";

import { clientGraph, routeSources } from "./client-graph";
import { parseSource, readSourceText, REPO_ROOT, REPO_SCAN_TIMEOUT_MS } from "./walk";

// A page outside the signed-in app gets only the texts its browser files can show; server components read the
// whole catalogue. next-intl renders a missing key as the literal dotted key rather than throwing, so a text a
// browser file uses but the scope omits would be visible in production with every static check green. This test
// reads the texts out of the browser files themselves, so neither a missing nor an unused entry can stay.
const LOCALE_ROOT = join("app", "[locale]");
const ROUTE_FILE = /(?:^|\/)(?:default|error|layout|loading|not-found|page|template)\.tsx$/u;
const WHOLE_CATALOGUE = /<(?:AppShell|ProtectedFrame)\b/u;

const SCOPES: Record<string, readonly string[]> = {
  CONNECT_AGENT_PAGE_MESSAGES,
  ENTRY_PAGE_MESSAGES,
  PUBLIC_PAGE_MESSAGES,
};

// A route file has the texts of the nearest layout above it that provides some, else those of the document.
function scopeOf(file: string): string | null {
  for (let folder = dirname(file); folder !== LOCALE_ROOT; folder = dirname(folder)) {
    const path = join(REPO_ROOT, folder, "layout.tsx");
    const layout = existsSync(path) ? readSourceText(path) : "";
    if (WHOLE_CATALOGUE.test(layout)) return null;
    const own = Object.keys(SCOPES).find((name) => layout.includes(name));
    if (own) return own;
  }
  return "PUBLIC_PAGE_MESSAGES";
}

const localeRoutes = routeSources(LOCALE_ROOT).filter((file) => ROUTE_FILE.test(file));
const pagesOf = (name: string) => localeRoutes.filter((file) => scopeOf(file) === name);
const ENTRIES = Object.keys(SCOPES).map((name) => ({
  name,
  scope: SCOPES[name],
  entries:
    name === "PUBLIC_PAGE_MESSAGES" ? [...routeSources("app", { deep: false }), ...pagesOf(name)] : pagesOf(name),
}));

const catalogue = JSON.parse(readFileSync(join(REPO_ROOT, "i18n", "locales", "en.json"), "utf8")) as Record<
  string,
  Record<string, unknown>
>;

const KEY = /^([A-Z][A-Za-z0-9]*)(?:\.([\w-]+)?(\.)?.*)?$/u;

function messagePathOf(text: string, open: boolean): string | null {
  const [, group, part, more] = KEY.exec(text) ?? [];
  if (!group || !(group in catalogue)) return null;
  if (part && part in catalogue[group] && (more || !open)) return `${group}.${part}`;
  return open || part === undefined ? group : null;
}

function isTranslationScope(node: ts.Node): boolean {
  return ts.isCallExpression(node.parent) && /^(?:use|get)Translations$/u.test(node.parent.expression.getText());
}

function messagePathsIn(file: string): Set<string> {
  const paths = new Set<string>();
  const source = parseSource(file, readSourceText(join(REPO_ROOT, file)));
  const visit = (node: ts.Node) => {
    let path: string | null = null;
    if (ts.isStringLiteralLike(node) && (node.text.includes(".") || isTranslationScope(node)))
      path = messagePathOf(node.text, false);
    if (ts.isTemplateExpression(node) && node.head.text.includes(".")) path = messagePathOf(node.head.text, true);
    if (path) paths.add(path);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return paths;
}

describe("scopeOf", () => {
  const protectedPages = join(LOCALE_ROOT, "(protected)");

  it.each([
    [join(LOCALE_ROOT, "(static)", "pricing", "page.tsx"), "PUBLIC_PAGE_MESSAGES"],
    [join(LOCALE_ROOT, "(entry)", "auth", "signin", "page.tsx"), "ENTRY_PAGE_MESSAGES"],
    [join(protectedPages, "connect-agent", "page.tsx"), "CONNECT_AGENT_PAGE_MESSAGES"],
    [join(protectedPages, "error.tsx"), "PUBLIC_PAGE_MESSAGES"],
    [join(protectedPages, "w", "[workspace]", "calendar", "page.tsx"), null],
  ])("finds the texts of %s", (file, scope) => {
    expect(localeRoutes).toContain(file);
    expect(scopeOf(file)).toBe(scope);
  });
});

describe.each(ENTRIES)("$name", ({ entries, scope }) => {
  const used = new Map<string, string>();
  for (const file of clientGraph(entries, { followLazy: true }).files)
    for (const path of messagePathsIn(file)) if (!used.has(path)) used.set(path, file);

  it(
    "holds every text a browser file of these pages can show",
    () => {
      const missing = [...used]
        .filter(([path]) => !scope.includes(path) && !scope.includes(path.split(".")[0]))
        .map(([path, file]) => `${path} (${file})`)
        .sort();

      expect(missing, `visitors would read these keys instead of words:\n${missing.join("\n")}`).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("holds nothing that no browser file of these pages uses", () => {
    const idle = scope.filter((path) => ![...used.keys()].some((key) => key === path || key.startsWith(`${path}.`)));

    expect(idle, `every visitor loads these texts for nothing:\n${idle.join("\n")}`).toEqual([]);
  });

  it("names only texts that exist, in order and once", () => {
    const picked = pickMessages(catalogue, scope) as Record<string, Record<string, unknown>>;
    const unknown = scope.filter((path) => {
      const [group, part] = path.split(".");
      return !(group in picked) || (part !== undefined && !(part in picked[group]));
    });

    expect(unknown).toEqual([]);
    expect(scope).toEqual([...new Set(scope)].sort((left, right) => left.localeCompare(right, "en")));
  });
});

describe("pickMessages", () => {
  const messages = { Common: { actions: { save: "Save" }, errors: { none: "None" } }, Footer: { terms: "Terms" } };

  it("takes a whole group or single parts of it", () => {
    expect(pickMessages(messages, ["Common.actions", "Footer"])).toEqual({
      Common: { actions: { save: "Save" } },
      Footer: { terms: "Terms" },
    });
    expect(pickMessages(messages, ["Common.actions", "Common.errors"])).toEqual({ Common: messages.Common });
  });

  it("leaves out what a language does not have", () => {
    expect(pickMessages({ Common: { actions: { save: "Save" } } }, ["Common.errors", "Footer"])).toEqual({});
  });
});
