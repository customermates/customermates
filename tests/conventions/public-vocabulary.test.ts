import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { readSourceText, REPO_ROOT, REPO_SCAN_TIMEOUT_MS, walkFiles } from "./walk";

const PUBLIC_PLACES = [
  "app/[locale]/(static)",
  "app/components/footer",
  "app/components/public-navigation",
  "components/acquisition",
  "components/marketing",
  "components/shared/not-found-page-view.tsx",
  "content",
  "core/fumadocs",
];

const ALL_PLACES = ["app", "components", "content", "core", "ee", "features"];

const OLD_CLASSES = [
  "glass-surface",
  "marketing-grid",
  "marketing-transition",
  "rounded-card",
  "rounded-panel",
  "text-display",
  "text-display-gradient",
  "text-display-sm",
  "text-eyebrow",
  "text-hero",
  "text-lede",
  "text-meta",
];

const APP_CLASSES = ["text-x-2xl", "text-x-3xl", "text-x-lg", "text-x-md", "text-x-sm", "text-x-xl", "text-x-xs"];

const EXCEPTIONS = [
  {
    classes: ["marketing-grid"],
    place: "components/marketing/page-hero.tsx",
    reason: "the head with a picture beside its text",
  },
  {
    classes: ["text-display-gradient"],
    place: "components/marketing/post-card.tsx",
    reason: "the title of the card at the top of the blog",
  },
  {
    classes: ["glass-surface", "text-display", "text-eyebrow", "text-lede"],
    place: "components/shared/not-found-page-view.tsx",
    reason: "the public page for an address that does not exist",
  },
  {
    classes: ["text-x-sm"],
    place: "components/shared/not-found-page-view.tsx",
    reason: "the card for the same case inside the app",
  },
  {
    classes: ["text-x-3xl", "text-x-md", "text-x-sm"],
    place: "app/[locale]/(static)/docs",
    reason: "the documentation keeps the type of the app",
  },
  {
    classes: ["text-x-2xl", "text-x-lg", "text-x-md", "text-x-sm", "text-x-xl"],
    place: "core/fumadocs/markdown-base-components.tsx",
    reason: "headings and paragraphs of the documentation and of long texts",
  },
];

const GUIDE = join(REPO_ROOT, "app", "[locale]", "(static)", "styleguide");

const styles = readdirSync(join(REPO_ROOT, "styles"))
  .filter((name) => name.endsWith(".css"))
  .map((name) => readSourceText(join(REPO_ROOT, "styles", name)))
  .join("\n");

function repoPath(path: string): string {
  return relative(REPO_ROOT, path).split(sep).join("/");
}

function isIn(path: string, place: string): boolean {
  return repoPath(path) === place || repoPath(path).startsWith(`${place}/`);
}

function filesIn(places: string[]): string[] {
  return walkFiles(
    REPO_ROOT,
    (path) => /\.(?:mdx|tsx?)$/u.test(path) && !path.includes("__tests__") && places.some((place) => isIn(path, place)),
  );
}

function classesIn(path: string, classes: string[]): string[] {
  const names = new RegExp(`(?<![\\w-])(?:${classes.join("|")})(?![\\w-])`, "gu");

  return [...new Set([...readSourceText(path).matchAll(names)].map((match) => match[0]))].sort();
}

function hasRule(name: string): boolean {
  const token = name.replace("rounded-", "radius-");

  return new RegExp(`(?:\\.${name}|@utility ${name}|--${token}(?=:))(?![\\w-])`, "u").test(styles);
}

function sizeOf(name: string, width: number): string {
  const stated = styles.match(new RegExp(`\\n\\.${name} \\{[^}]*?font-size: ([^;]+);`, "u"))?.[1] ?? "";
  const token = stated.match(/^var\((--[\w-]+)\)$/u)?.[1];
  const rule = token ? (styles.match(new RegExp(`${token}: ([^;]+);`, "u"))?.[1] ?? "") : stated;
  const fluid = rule.match(/^clamp\(([\d.]+)rem, ([\d.]+)rem \+ ([\d.]+)vw, ([\d.]+)rem\)$/u);
  const [smallest, start, growth, largest] = (fluid?.slice(1) ?? []).map(Number);
  const pixels = fluid
    ? Math.min(Math.max(smallest * 16, start * 16 + (growth * width) / 100), largest * 16)
    : Number.parseFloat(rule) * 16;

  return `${Number(pixels.toFixed(1))}px`;
}

describe("one vocabulary on the public pages", () => {
  it(
    "takes type, corners, glass and grids from the mk classes or from plain utilities",
    () => {
      const files = filesIn(PUBLIC_PLACES);
      const allowed = (path: string) =>
        EXCEPTIONS.filter(({ place }) => isIn(path, place)).flatMap(({ classes }) => classes);
      const offences = files.flatMap((path) =>
        classesIn(path, [...OLD_CLASSES, ...APP_CLASSES])
          .filter((name) => !allowed(path).includes(name))
          .map((name) => `${repoPath(path)}: ${name}`),
      );

      expect(files.length).toBeGreaterThan(300);
      expect(offences).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "lists only exceptions that are still needed",
    () => {
      const needless = EXCEPTIONS.flatMap(({ classes, place }) => {
        const found = filesIn([place]).flatMap((path) => classesIn(path, classes));

        return classes.filter((name) => !found.includes(name)).map((name) => `${place}: ${name}`);
      });

      expect(needless).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it(
    "keeps an older rule only as long as a page uses it",
    () => {
      const used = new Set(filesIn(ALL_PLACES).flatMap((path) => classesIn(path, OLD_CLASSES)));

      expect(OLD_CLASSES.filter(hasRule)).toEqual(OLD_CLASSES.filter((name) => used.has(name)));
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});

describe("the style guide tells the truth", () => {
  const chapters = walkFiles(GUIDE, (path) => path.endsWith(".tsx"));

  it("names only classes and tokens that a style sheet declares", () => {
    const classes = new Set([...styles.matchAll(/\.((?:mk|marketing)-[a-z0-9-]+)/gu)].map((match) => match[1]));
    const tokens = [...new Set([...styles.matchAll(/(--[a-z][a-z0-9-]*):/gu)].map((match) => match[1]))];
    const unknown = chapters.flatMap((path) => {
      const source = readSourceText(path);
      const namedClasses = [...source.matchAll(/(?<![\w/-])(?:mk|marketing)-[a-z0-9-]+/gu)].map((match) => match[0]);
      const namedTokens = [...source.matchAll(/(?<=["'`])--[a-z][a-z0-9-]*|--(?:mk|marketing)-[a-z0-9-]+/gu)].map(
        (match) => match[0],
      );

      return [
        ...namedClasses.filter((name) => !classes.has(name)),
        ...namedTokens.filter((name) => !tokens.some((token) => token === name || token.startsWith(`${name}-`))),
      ].map((name) => `${repoPath(path)}: ${name}`);
    });

    expect(chapters.length).toBeGreaterThan(8);
    expect(classes.has("mk-card")).toBe(true);
    expect(unknown).toEqual([]);
  });

  it("states the sizes the style sheet has", () => {
    const contract = readSourceText(join(GUIDE, "components", "responsive-contract.tsx"));
    const ladder = [
      ...contract.matchAll(/at1440: "([^"]+)", at375: "([^"]+)", at768: "([^"]+)", role: "\.([^"]+)"/gu),
    ].map(([, at1440, at375, at768, role]) => ({ at1440, at375, at768, role }));

    expect(ladder.map(({ role }) => role)).toEqual(["mk-hero", "mk-display", "mk-heading", "mk-title", "mk-lede"]);
    expect(ladder).toEqual(
      ladder.map(({ role }) => ({
        at1440: sizeOf(role, 1440),
        at375: sizeOf(role, 375),
        at768: sizeOf(role, 768),
        role,
      })),
    );
    for (const name of ["mk-body", "mk-eyebrow", "mk-caption"])
      expect(contract).toContain(`.${name} ${sizeOf(name, 1440)}`);
  });
});
