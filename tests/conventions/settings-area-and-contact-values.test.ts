import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  PRODUCT_SOURCES,
  type Finding,
  type SourceFile,
  expectNoFindings,
  finding,
  sourceFromText,
  tagNameOf,
  visit,
} from "./design-system-scan";
import { REPO_ROOT, walkFiles } from "./walk";

function literalFindings(sources: SourceFile[], pattern: RegExp) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!ts.isStringLiteralLike(node) && !ts.isTemplateHead(node)) return;
      if (pattern.test(node.text)) findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });

  return findings;
}

function englishMessages(): Record<string, Record<string, unknown>> {
  return JSON.parse(readFileSync(join(REPO_ROOT, "i18n", "locales", "en.json"), "utf8")) as Record<
    string,
    Record<string, unknown>
  >;
}

const PROTECTED_ROUTES = join("app", "[locale]", "(protected)");
const RETIRED_ROUTE_DIRECTORIES = ["company", "profile"];
const RETIRED_ROUTE = /^\/(?:company|profile)(?:[/?#]|$)/;
const RETIRED_DOCS_LINK = /\]\(\/(?:company|profile)(?:[/?#)])/;

describe("rule 43: Settings is one area, the old company and profile routes are gone", () => {
  it("has no company or profile route directories", () => {
    const present = RETIRED_ROUTE_DIRECTORIES.filter((directory) =>
      existsSync(join(REPO_ROOT, PROTECTED_ROUTES, directory)),
    );
    expect(present).toEqual([]);
  });

  it("links no product surface to a /company or /profile route", () => {
    expectNoFindings(literalFindings(PRODUCT_SOURCES, RETIRED_ROUTE));
  });

  it("links no docs page to a /company or /profile route", () => {
    const pages = walkFiles(join(REPO_ROOT, "content", "docs"), (path) => path.endsWith(".mdx"))
      .filter((path) => RETIRED_DOCS_LINK.test(readFileSync(path, "utf8")))
      .map((path) => relative(REPO_ROOT, path));
    expect(pages).toEqual([]);
  });

  it("recognizes a route literal and leaves module paths alone", () => {
    const source = sourceFromText(
      "links.tsx",
      'const a = "/company/members";\nconst b = `/profile?tab=${tab}`;\nimport c from "@/features/company/x";',
    );
    expect(literalFindings([source], RETIRED_ROUTE).map(({ line }) => line)).toEqual([1, 2]);
  });
});

const SETTINGS_NAVIGATION = {
  account: "Account",
  activity: "Audit log",
  agents: "Agents",
  billing: "Billing",
  connections: "Connections",
  deliveries: "Webhook log",
  general: "General",
  incomingWebhooks: "Incoming webhooks",
  members: "Members",
  profile: "Profile & preferences",
  roles: "Roles",
  webhooks: "Webhooks",
  workspace: "Workspace",
  workspaces: "Workspaces",
};

const NAVIGATION_NAMESPACES = ["NavigationBar", "SettingsNav", "WorkspaceMenu"];
const RETIRED_BILLING_SEGMENTS = new Set(["plan", "plans", "subscription"]);

function protectedPageSegments() {
  return walkFiles(join(REPO_ROOT, PROTECTED_ROUTES), (path) => path.endsWith(`${sep}page.tsx`)).flatMap((path) =>
    relative(join(REPO_ROOT, PROTECTED_ROUTES), path)
      .split(sep)
      .slice(0, -1)
      .map((segment) => ({ segment, page: relative(REPO_ROOT, path) })),
  );
}

describe("rules 43 and 51: the Settings area names and Billing", () => {
  it("names the Settings area entries exactly as decided", () => {
    expect(englishMessages().SettingsNav).toEqual(SETTINGS_NAVIGATION);
  });

  it("calls the plan area Billing in every navigation label", () => {
    const messages = englishMessages();
    const planLabels = NAVIGATION_NAMESPACES.flatMap((namespace) =>
      Object.entries(messages[namespace] ?? {})
        .filter(([, value]) => typeof value === "string" && /\bPlan\b/.test(value))
        .map(([key]) => `${namespace}.${key}`),
    );
    expect(planLabels).toEqual([]);
  });

  it("serves the billing page under billing, never under a plan or subscription route", () => {
    const retired = protectedPageSegments()
      .filter(({ segment }) => RETIRED_BILLING_SEGMENTS.has(segment))
      .map(({ page }) => page);
    expect(retired).toEqual([]);
  });
});

const SETTINGS_PAGE_SOURCES = [
  "app/[locale]/(protected)/w/[workspace]/settings/",
  "components/agent-jobs/",
  "components/agent-keys/",
  "components/agent-runners/",
  "components/ai-connection/",
  "components/forms/settings-form-skeleton.tsx",
];
const BILLING_SOURCES = "app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/subscription/";
const OWN_COLUMN_WIDTH = /(?:^|[\s:])max-w-(?!full(?:\s|$)|\[\d+%\])/;

function settingsPageSources() {
  return PRODUCT_SOURCES.filter(
    ({ file }) => SETTINGS_PAGE_SOURCES.some((prefix) => file.startsWith(prefix)) && !file.startsWith(BILLING_SOURCES),
  );
}

function isInsideTag(node: ts.Node, tagName: string) {
  for (let parent = node.parent; parent; parent = parent.parent) if (tagNameOf(parent) === tagName) return true;
  return false;
}

function cardOnPageFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (tagNameOf(node) !== "AppCard" || isInsideTag(node, "AppModal")) return;
      findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });

  return findings;
}

describe("the settings pages share one column", () => {
  it("takes the width of the column from SettingsPage, never from a class of its own", () => {
    expectNoFindings(literalFindings(settingsPageSources(), OWN_COLUMN_WIDTH));
  });

  it("recognizes a width of its own and leaves the size of a dialog alone", () => {
    const source = sourceFromText(
      "settings.tsx",
      [
        'const column = <div className="flex w-full max-w-4xl flex-col" />;',
        'const wideOnly = <div className="lg:max-w-[52rem]" />;',
        'const cutOff = <span className="block max-w-full truncate" />;',
        'const shareOfARow = <span className="max-w-[50%] truncate" />;',
        'const dialog = <AppModal size="3xl" />;',
      ].join("\n"),
    );
    expect(literalFindings([source], OWN_COLUMN_WIDTH).map(({ line }) => line)).toEqual([1, 2]);
  });

  it("puts a section into a SettingsPanel, never into a card of a dialog", () => {
    expectNoFindings(cardOnPageFindings(settingsPageSources()));
  });

  it("recognizes a card on the page and leaves the card of a dialog alone", () => {
    const source = sourceFromText(
      "settings.tsx",
      "const a = <section><AppCard>{list}</AppCard></section>;\nconst b = <AppModal><AppCard>{form}</AppCard></AppModal>;",
    );
    expect(cardOnPageFindings([source]).map(({ line }) => line)).toEqual([1]);
  });
});

const CONTACT_HREF_OWNER = "core/utils/contact-href.ts";
const CONTACT_SCHEME = /^(?:mailto|tel):/i;

function handBuiltContactLinkFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!ts.isStringLiteralLike(node) && !ts.isTemplateHead(node)) return;
      if (!CONTACT_SCHEME.test(node.text)) return;
      const bareScheme = ts.isStringLiteralLike(node) && node.text.replace(CONTACT_SCHEME, "") === "";
      if (!bareScheme) findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });

  return findings;
}
const CONTACT_VALUE_SURFACES = [
  "components/records/record-value.tsx",
  "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-channels.tsx",
];

describe("rule 53: email, phone and web address values open or copy through one renderer", () => {
  it("builds mailto and tel links for contact values only through contactHref", () => {
    expectNoFindings(
      handBuiltContactLinkFindings(PRODUCT_SOURCES.filter(({ file }) => file !== CONTACT_HREF_OWNER)),
    );
  });

  it("renders record fields and Channels identifiers with the shared ContactValue", () => {
    const missing = CONTACT_VALUE_SURFACES.filter(
      (file) => !readFileSync(join(REPO_ROOT, file), "utf8").includes("<ContactValue"),
    );
    expect(missing).toEqual([]);
  });

  it("recognizes a hand-built contact link and ignores a bare scheme", () => {
    const source = sourceFromText(
      "contact.tsx",
      'const a = `mailto:${email}`;\nconst b = "tel:+4930123";\nconst c = ["mailto:", "tel:"];',
    );
    expect(handBuiltContactLinkFindings([source]).map(({ line }) => line)).toEqual([1, 2]);
  });
});
