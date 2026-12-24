import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import postcss from "postcss";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, walkFiles } from "./walk";

import { BREAKPOINT_QUERY } from "@/hooks/use-media-query";

const SCANNED_ROOTS = [
  join(REPO_ROOT, "app", "[locale]", "(static)", "styleguide"),
  join(REPO_ROOT, "components", "marketing", "visuals"),
];

const ISOLATED_MARKETING_COMPONENTS = [
  "components/marketing/marketing-container.tsx",
  "components/marketing/marketing-section.tsx",
  "components/marketing/browser-frame.tsx",
  "components/marketing/process-steps.tsx",
].map((path) => join(REPO_ROOT, path));

const GLOBALS_CSS = join(REPO_ROOT, "styles", "globals.css");
const VOCABULARY_CSS = join(REPO_ROOT, "styles", "vocabulary.css");
const MARKETING_CSS = join(REPO_ROOT, "styles", "marketing.css");

const RULES = [
  {
    id: "wash-as-resting-fill",
    pattern: /\bbg-(muted|accent|selected|placeholder)\/\d+/g,
    reason:
      "a wash carries state, not resting elevation, and inverts between themes when pinned to a surface. Use bg-card, bg-background or bg-sidebar.",
  },
  {
    id: "foreground-alpha-border",
    pattern: /\bborder-(foreground|background)\/\d+/g,
    reason:
      "borders come from --border, --input or --border-strong, whose alphas are derived per theme.",
  },
  {
    id: "raw-colour",
    pattern: /(?:rgba?\(\s*\d|#[0-9a-fA-F]{6}\b)/g,
    reason:
      "colour comes from the tokens in styles/globals.css, never from a literal.",
  },
  {
    id: "bespoke-radius",
    pattern: /\brounded-\[[^\]]+\]/g,
    reason:
      "radius comes from the --mk-radius scale, as in rounded-(--mk-radius-lg), or from the --radius scale.",
  },
  {
    id: "bespoke-breakpoint",
    pattern: /\b(?:min|max)-\[\d+(?:rem|px)\]:/g,
    reason:
      "the target marketing navigation boundary is the nav: variant, defined once as --breakpoint-nav.",
  },
  {
    id: "bespoke-display-size",
    pattern: /\btext-\[clamp\(/g,
    reason:
      "display sizes come from .mk-hero, .mk-display and .mk-heading.",
  },
];

function scannedFiles(): string[] {
  return [
    ...SCANNED_ROOTS.flatMap((root) =>
      walkFiles(
        root,
        (path) => /\.tsx$/.test(path) && !path.includes("__tests__"),
      ),
    ),
    ...ISOLATED_MARKETING_COMPONENTS,
  ];
}

describe("marketing token discipline", () => {
  const files = scannedFiles();

  it("scans only the noindex guide and its isolated visual layer", () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files.map((file) => relative(REPO_ROOT, file))).not.toContain(
      "app/components/public-navigation/public-navbar.tsx",
    );
  });

  for (const rule of RULES) {
    it(`rejects ${rule.id}`, () => {
      const offences: string[] = [];

      for (const file of files) {
        const source = readFileSync(file, "utf8");
        source.split("\n").forEach((line, index) => {
          const matches = line.match(new RegExp(rule.pattern.source, "g"));
          if (matches)
            offences.push(
              `${relative(REPO_ROOT, file)}:${index + 1} ${matches.join(", ")}`,
            );
        });
      }

      expect(offences, `${rule.reason}\n${offences.join("\n")}`).toEqual([]);
    });
  }
});

describe("marketing navigation breakpoint", () => {
  it("states the target guide-switcher boundary once", () => {
    const css = readFileSync(GLOBALS_CSS, "utf8");
    const declared = css.match(/--breakpoint-nav:\s*([^;]+);/);

    expect(
      declared,
      "styles/globals.css must declare --breakpoint-nav",
    ).not.toBeNull();
    expect(BREAKPOINT_QUERY.nav).toBe(`(min-width: ${declared?.[1].trim()})`);
  });

  it("keeps the sm, md and lg queries on the Tailwind breakpoints", () => {
    const theme = readFileSync(join(REPO_ROOT, "node_modules", "tailwindcss", "theme.css"), "utf8");

    for (const name of ["sm", "md", "lg"] as const) {
      const declared = theme.match(new RegExp(`--breakpoint-${name}:\\s*([^;]+);`));

      expect(declared, `tailwindcss/theme.css must declare --breakpoint-${name}`).not.toBeNull();
      expect(BREAKPOINT_QUERY[name]).toBe(`(min-width: ${declared?.[1].trim()})`);
    }
  });
});

describe("order of the style sheets", () => {
  it("keeps the classes of the public pages below the utilities, so a utility beside one of them works", () => {
    expect(readFileSync(GLOBALS_CSS, "utf8")).toContain(
      '\n@import "./vocabulary.css" layer(components);\n@import "./marketing.css" layer(components);\n',
    );
    for (const sheet of [VOCABULARY_CSS, MARKETING_CSS]) expect(readFileSync(sheet, "utf8")).not.toContain("@layer");
  });

  it("draws a class of the shared sheet only there", () => {
    const selectorsIn = (sheet: string) => {
      const found = new Set<string>();
      postcss.parse(readFileSync(sheet, "utf8")).walkRules((rule) => {
        for (const selector of rule.selectors) if (/^\.(?:marketing|mk)-/u.test(selector)) found.add(selector);
      });

      return found;
    };
    const shared = selectorsIn(VOCABULARY_CSS);

    expect(shared).toContain(".mk-card");
    expect([...selectorsIn(MARKETING_CSS)].filter((selector) => shared.has(selector))).toEqual([]);
  });
});

describe("tokens of the public pages", () => {
  const declaredFor = (theme: string) => {
    const tokens = new Map<string, string>();
    for (const sheet of [GLOBALS_CSS, VOCABULARY_CSS, MARKETING_CSS])
      postcss.parse(readFileSync(sheet, "utf8")).walkRules((rule) => {
        if (!rule.selectors.includes(theme)) return;
        rule.walkDecls(/^--/u, ({ prop, value }) => {
          tokens.set(prop, value);
        });
      });

    return tokens;
  };

  it("are worked out again in a part of a page that shows the other theme", () => {
    const root = declaredFor(":root");
    const light = declaredFor(".light");
    const dark = declaredFor(".dark");
    const stale = [...root]
      .filter(([name]) => name.startsWith("--mk-") && !(light.has(name) && dark.has(name)))
      .filter(([, value]) => [...value.matchAll(/var\((--[\w-]+)/gu)].some(([, used]) => dark.has(used)))
      .map(([name]) => name);

    expect(root.get("--mk-ink")).toBe("var(--foreground)");
    expect(stale).toEqual([]);
  });
});

describe("style-guide CSS isolation", () => {
  it("keeps current public radii and the approved dark ladder", () => {
    const css = readFileSync(GLOBALS_CSS, "utf8");

    expect(css).toContain("--radius-sm: calc(var(--radius) - 4px);");
    expect(css).toContain("--radius-md: calc(var(--radius) - 2px);");
    expect(css).toContain("--radius-xl: calc(var(--radius) + 4px);");
    expect(css).toContain("--container-marketing: 80rem;");
    expect(readFileSync(MARKETING_CSS, "utf8")).toMatch(
      /\.marketing-container-wide\s*\{\s*max-width:\s*96rem;/u,
    );
    expect(css).toMatch(/\.dark \{[\s\S]*?--background:\s*#0d0d10;/u);
    expect(css).toMatch(/\.dark \{[\s\S]*?--card:\s*#151518;/u);
    expect(css).toMatch(
      /\.dark \{[\s\S]*?--border:\s*rgb\(255 255 255 \/ 7\.5%\);/u,
    );
    expect(css).toMatch(/\.dark \{[\s\S]*?--sidebar:\s*#08080b;/u);
    expect(css).not.toMatch(/(?:^|\n):root\s*\{[^}]*color-scheme:/u);
    expect(css).not.toMatch(/inverse/u);
  });

  it("declares the two display sizes of the public pages once", () => {
    const sheets = [GLOBALS_CSS, VOCABULARY_CSS, MARKETING_CSS].map((sheet) => readFileSync(sheet, "utf8")).join("\n");

    expect(sheets.match(/--mk-hero-size: clamp\(2\.5rem, 1\.55rem \+ 3\.8vw, 4\.5rem\);/gu)).toHaveLength(1);
    expect(sheets.match(/--mk-display-size: clamp\(2rem, 1\.55rem \+ 1\.8vw, 3rem\);/gu)).toHaveLength(1);
    expect(sheets).not.toMatch(/font-size:\s*clamp\((?:2\.5rem, 1\.55rem|2rem, 1\.55rem)/u);
  });
});
