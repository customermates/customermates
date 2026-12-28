import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { OVERLAY_DRAWER_HANDLE_CLOSE_CLASS } from "@/components/ui/overlay-contract";

import { REPO_ROOT, walkFiles } from "./walk";

const SCANNED_DIRECTORIES = ["app", "components", "features", "ee", "core", "workflows"];

/**
 * CUS-60 pins the overlay contract that shadcn does not ship: every overlay derives its
 * block size from the dynamic-viewport tokens in styles/globals.css, and every floating
 * surface goes through a collision-aware primitive rather than positioning itself.
 *
 * Only rules that are mechanically decidable live here. Notably absent, on purpose:
 *
 *  - "exactly one scroll owner per overlay" is undecidable statically, because whether a
 *    second container is actually scrollable depends on content height at runtime. That
 *    is asserted in the browser harness instead.
 *  - a repo-wide `vw` ban would fire on legitimate marketing layout.
 *  - banning inline `style={{ top, left }}` would fire on every legitimate inline style;
 *    there is no reliable way to tell positioning from theming.
 */

/**
 * Block-axis only. `vh` is the large viewport on mobile, so it overflows below the fold
 * whenever browser chrome is showing, and it does not shrink for the on-screen keyboard.
 * Inline-axis `vw` has no equivalent failure mode and stays allowed for width clamps.
 */
const LEGACY_VIEWPORT_UNIT = /\b(?:max-|min-)?h-(?:\[[^\]]*?\dvh\b[^\]]*\]|screen\b)/;
const RAW_SAFE_AREA = /env\(\s*safe-area-inset-/;
const QUOTED_CLASS_STRING = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
const OUTSIDE_INSET = /^-?(?:top|bottom|left|right|start|end)-full$/;

function classTokenSets(text: string) {
  return [...text.matchAll(QUOTED_CLASS_STRING)].map((match) =>
    (match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/).map((token) => token.slice(token.lastIndexOf(":") + 1)),
  );
}

function isFixedFloatingSurface(text: string) {
  return classTokenSets(text).some(
    (tokens) => tokens.includes("fixed") && tokens.some((token) => token.startsWith("z-")),
  );
}

function isDetachedAbsolutePanel(text: string) {
  return classTokenSets(text).some(
    (tokens) => tokens.includes("absolute") && tokens.some((token) => OUTSIDE_INSET.test(token)),
  );
}

/** The state rule of the animation is stronger than a plain `motion-reduce:animate-none`, so the `!` is needed. */
function linesThatMoveForEverybody(file: string, text: string) {
  return text
    .split("\n")
    .flatMap((line, index) =>
      line.includes("data-[state=open]:animate-in") && !line.includes("motion-reduce:animate-none!")
        ? [`${file}:${index + 1}`]
        : [],
    );
}

/**
 * Raw `fixed` surfaces that are not overlays and must stay hand-positioned. Each entry is
 * a repo-relative path; the stale-allowlist test below fails if one stops matching.
 */
const FIXED_SURFACE_ALLOWLIST = new Set([
  "components/ui/dialog.tsx",
  "components/ui/sheet.tsx",
  "components/ui/drawer.tsx",
  "components/ui/alert-dialog.tsx",
  "components/ui/sidebar.tsx",
  "components/shared/loading-overlay.tsx",
]);

const DETACHED_PANEL_EXEMPTIONS = new Map([
  ["app/[locale]/(protected)/w/[workspace]/calendar/components/planner-timeline.tsx", "entry label beside a bar"],
  [
    "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-calendar-drag.tsx",
    "time label above the dragged event",
  ],
  ["components/data-view/row-actions.tsx", "fade drawn before the row action cell"],
  ["components/forms/form-control-row.tsx", "start addon beside the control"],
  ["components/ui/sidebar.tsx", "hover line on the sidebar rail"],
]);

const PRIMITIVE_DEFAULTS: { file: string; mustContain: string[] }[] = [
  {
    file: "components/ui/popover.tsx",
    mustContain: [
      "max-h-(--radix-popover-content-available-height)",
      "max-w-(--radix-popover-content-available-width)",
      "collisionPadding",
      "popover-footer",
      "onOpenAutoFocus = focusOverlayContent",
    ],
  },
  {
    file: "components/ui/dropdown-menu.tsx",
    mustContain: [
      "max-h-(--radix-dropdown-menu-content-available-height)",
      "max-w-(--radix-dropdown-menu-content-available-width)",
      "calc(var(--radix-dropdown-menu-content-available-width,100dvw)",
      "collisionPadding",
    ],
  },
  {
    file: "components/ui/select.tsx",
    mustContain: [
      "max-h-(--radix-select-content-available-height)",
      "--radix-select-content-available-width",
      'position = "popper"',
      "collisionPadding",
      "sideOffset = 4",
    ],
  },
  {
    file: "components/ui/tooltip.tsx",
    mustContain: ["--radix-tooltip-content-available-width", "collisionPadding"],
  },
  { file: "components/ui/dialog.tsx", mustContain: ["max-h-(--overlay-block-budget)"] },
  { file: "components/ui/alert-dialog.tsx", mustContain: ["max-h-(--overlay-block-budget)"] },
  { file: "components/ui/sheet.tsx", mustContain: ["max-h-(--sheet-block-budget)", "sheet-body"] },
  { file: "components/ui/drawer.tsx", mustContain: ["max-h-(--sheet-block-budget)", "drawer-body"] },
];

const CONTROLLED_FOCUS_RETURN_SURFACES = [
  "components/modal/app-modal.tsx",
  "components/modal/confirm-dialog.tsx",
  "components/ui/command.tsx",
];

const DOCUMENTED_OVERLAY_TYPES = [
  "Tooltip",
  "Dropdown menu",
  "Select",
  "Popover",
  "AppModal",
  "AlertDialog",
  "Sheet",
  "Drawer",
  "CommandDialog",
];

const OVERLAY_FOOTER_COMPONENTS = ["DialogFooter", "DrawerFooter", "SheetFooter", "PopoverFooter"];

const OVERLAY_FOOTER_DIVIDER = new RegExp(
  `<(?:${OVERLAY_FOOTER_COMPONENTS.join("|")})\\b(?:(?!>).)*\\bborder-(?:t|b)\\b(?:(?!>).)*>`,
  "gs",
);

const SHARED_OVERLAY_FOOTERS = [
  ["components/card/app-card-footer.tsx", "AppCardFooter"],
  ["components/ui/dialog.tsx", "DialogFooter"],
  ["components/ui/drawer.tsx", "DrawerFooter"],
  ["components/ui/sheet.tsx", "SheetFooter"],
  ["components/ui/popover.tsx", "PopoverFooter"],
] as const;

function sourceFiles() {
  return SCANNED_DIRECTORIES.flatMap((directory) =>
    walkFiles(join(REPO_ROOT, directory), (path) => /\.tsx?$/.test(path)),
  );
}

type Line = { file: string; line: number; text: string };

function allLines(): Line[] {
  const lines: Line[] = [];
  for (const absolute of sourceFiles()) {
    const file = relative(REPO_ROOT, absolute);
    const text = readFileSync(absolute, "utf8");
    text.split("\n").forEach((raw, index) => lines.push({ file, line: index + 1, text: raw }));
  }
  return lines;
}

const LINES = allLines();

function violations(match: (line: Line) => boolean, skip: (file: string) => boolean = () => false) {
  return LINES.filter((line) => !skip(line.file) && match(line)).map(
    (line) => `${line.file}:${line.line}: ${line.text.trim().slice(0, 160)}`,
  );
}

function sourcePatternViolations(pattern: RegExp) {
  const found: string[] = [];

  for (const absolute of sourceFiles()) {
    const file = relative(REPO_ROOT, absolute);
    const text = readFileSync(absolute, "utf8");

    for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags))) {
      const line = text.slice(0, match.index).split("\n").length;
      found.push(`${file}:${line}: ${match[0].replace(/\s+/g, " ").slice(0, 160)}`);
    }
  }

  return found;
}

function functionSource(file: string, functionName: string) {
  const text = readFileSync(join(REPO_ROOT, file), "utf8");
  const start = text.indexOf(`function ${functionName}(`);
  if (start === -1) return "";

  const next = text.indexOf("\nfunction ", start + 1);
  return text.slice(start, next === -1 ? text.length : next);
}

const OVERLAY_FOOTER_BLOCK = /<AppCardFooter\b[^>]*>[\s\S]*?<\/AppCardFooter>/g;

/**
 * Components that render their own AppCardFooter. Wrapping one in a second footer doubles the
 * padding and the safe-area inset, and neither is visible in a static read of the call site.
 */
const SELF_FOOTERING_COMPONENTS = /<FormFooterActions\b/;

function nestedOverlayFooterViolations(sources: { file: string; text: string }[]) {
  const found: string[] = [];

  for (const { file, text } of sources)
    for (const match of text.matchAll(OVERLAY_FOOTER_BLOCK)) {
      const inner = match[0].slice(match[0].indexOf(">") + 1);
      if (!SELF_FOOTERING_COMPONENTS.test(inner) && !inner.includes("<AppCardFooter")) continue;

      const line = text.slice(0, match.index).split("\n").length;
      found.push(`${file}:${line}: ${match[0].replace(/\s+/g, " ").slice(0, 160)}`);
    }

  return found;
}

/** The arrow of a function in an attribute does not end the tag. */
const APP_MODAL_TAG = /<AppModal\b((?:=>|[^>])*)>/g;

function sideWindowsWithMovingActions(file: string, text: string) {
  if (!text.includes("<AppCard") && !text.includes("<UnsavedChangesBar")) return [];

  return [...text.matchAll(APP_MODAL_TAG)].flatMap(([, attributes]) => {
    if (!/\ssheet\b/.test(attributes)) return [];
    const body = /bodyClassName="([^"]*)"/.exec(attributes)?.[1].split(/\s+/) ?? [];
    return ["flex", "flex-col", "overflow-hidden"].every((name) => body.includes(name)) ? [] : [file];
  });
}

/** Windows whose hidden title says something else than the heading that is seen. */
const HEADING_BESIDE_TITLE = new Set(["components/automations/canvas/automation-drawer-shell.tsx"]);

/** Sees headings in the file of the window only, not those of a part it draws from elsewhere. */
function windowsWithTwoHeadings(sources: { file: string; text: string }[]) {
  return sources.flatMap(({ file, text }) => {
    if (HEADING_BESIDE_TITLE.has(file) || !/<h2\b/.test(text)) return [];
    const hidden = [...text.matchAll(APP_MODAL_TAG)].some(
      ([, attributes]) => !/\b(?:titleInContent|visibleTitle)\b/.test(attributes),
    );
    return hidden ? [file] : [];
  });
}

function windowsWithoutTitle(sources: { file: string; text: string }[]) {
  return sources.flatMap(({ file, text }) => {
    const promised = [...text.matchAll(APP_MODAL_TAG)].some(([, attributes]) => /\btitleInContent\b/.test(attributes));
    return promised && !/<AppModal(?:Title|Heading|Name)\b|=\{AppModalTitle\}/.test(text) ? [file] : [];
  });
}

const APP_MODAL_HEADER = /<AppCardHeader\b[^>]*>[\s\S]*?<\/AppCardHeader>/g;
const INTERACTIVE_HEADER_DESCENDANT =
  /<(?:AppModalAction|Button|button|a|Link|IntlLink|Checkbox|Switch|Form[A-Z][A-Za-z]+|[A-Z][A-Za-z]+Trigger)\b/;

function appModalHeaderActionViolations(sources: { file: string; text: string }[]) {
  const found: string[] = [];

  for (const { file, text } of sources) {
    if (!text.includes("<AppModal")) continue;

    for (const match of text.matchAll(APP_MODAL_HEADER)) {
      if (!INTERACTIVE_HEADER_DESCENDANT.test(match[0])) continue;

      const line = text.slice(0, match.index).split("\n").length;
      found.push(`${file}:${line}: ${match[0].replace(/\s+/g, " ").slice(0, 160)}`);
    }
  }

  return found;
}

describe("overlay contract", () => {
  it("keeps the decision guide beside the shared primitives", () => {
    const guide = readFileSync(join(REPO_ROOT, "components/ui/overlay-contract.md"), "utf8");

    for (const type of DOCUMENTED_OVERLAY_TYPES) expect(guide).toContain(`**${type}**`);
    expect(guide).toContain("../../tests/conventions/overlay-contract.test.ts");
    expect(guide).toContain("Preferred patterns:");
    expect(guide).toContain("Prohibited patterns:");
  });

  it("places the close button of a drawer beside its title, and at the top beside actions", () => {
    const classes = OVERLAY_DRAWER_HANDLE_CLOSE_CLASS.split(" ");

    expect(classes).toContain("group-data-[vaul-drawer-direction=bottom]/drawer-content:top-9");
    expect(classes).toContain("group-data-[overlay-actions]/drawer-content:top-[1.375rem]!");
  });

  it("uses no legacy viewport units", () => {
    const found = violations((line) => LEGACY_VIEWPORT_UNIT.test(line.text));

    expect(found, `Use the overlay tokens or svh/dvh instead of vh/vw/screen:\n${found.join("\n")}`).toEqual([]);
  });

  it("reads safe-area insets through the shared tokens", () => {
    const found = violations((line) => RAW_SAFE_AREA.test(line.text));

    expect(found, `Use var(--safe-top|right|bottom|left) from styles/globals.css:\n${found.join("\n")}`).toEqual([]);
  });

  it(
    "routes floating surfaces through a collision-aware primitive",
    () => {
      const found = violations(
        (line) => isFixedFloatingSurface(line.text),
        (file) => FIXED_SURFACE_ALLOWLIST.has(file),
      );

      expect(
        found,
        `Compose Popover, Dialog, Sheet or Drawer instead of a raw fixed layer:\n${found.join("\n")}`,
      ).toEqual([]);
    },
  );

  it("has no detached absolute dropdown panels", () => {
    const found = violations(
      (line) => isDetachedAbsolutePanel(line.text),
      (file) => DETACHED_PANEL_EXEMPTIONS.has(file),
    );
    const stale = [...DETACHED_PANEL_EXEMPTIONS.keys()].filter(
      (file) => !LINES.some((line) => line.file === file && isDetachedAbsolutePanel(line.text)),
    );

    expect(
      found,
      `An absolute panel placed outside its anchor is clipped by scrolling ancestors and cannot flip. Use Popover:\n${found.join("\n")}`,
    ).toEqual([]);
    expect(stale, `No longer placed outside its anchor, drop from the exemptions:\n${stale.join("\n")}`).toEqual([]);
  });

  it("pins the viewport contract", () => {
    const layout = readFileSync(join(REPO_ROOT, "app/layout.tsx"), "utf8");

    expect(layout).toContain('viewportFit: "cover"');
    expect(layout).toContain('interactiveWidget: "resizes-content"');
    expect(layout).not.toContain("maximumScale");
    expect(layout).not.toContain("userScalable");
  });

  it("pins the shared primitive defaults", () => {
    const missing: string[] = [];

    for (const { file, mustContain } of PRIMITIVE_DEFAULTS) {
      const text = readFileSync(join(REPO_ROOT, file), "utf8");
      for (const needle of mustContain) if (!text.includes(needle)) missing.push(`${file}: missing ${needle}`);
    }

    expect(missing, missing.join("\n")).toEqual([]);
  });

  it("keeps AppModal responsive while supporting guarded wide task modals", () => {
    const appModal = readFileSync(join(REPO_ROOT, "components/modal/app-modal.tsx"), "utf8");

    expect(appModal).toContain('useIsWiderThan("md")');
    expect(appModal).toMatch(/<Dialog\b[^>]*\bopen={isOpen}/);
    expect(appModal).toMatch(/<Drawer\b[^>]*\bopen={isOpen}/);
    expect(appModal).toContain("sizeClassMap[size]");
  });

  it("keeps task overlay headers left-aligned", () => {
    const contract = readFileSync(join(REPO_ROOT, "components/ui/overlay-contract.ts"), "utf8");
    expect(contract).toContain('OVERLAY_HEADER_ALIGNMENT_CLASS = "text-left"');

    for (const file of ["dialog.tsx", "drawer.tsx", "sheet.tsx", "popover.tsx"]) {
      const primitive = readFileSync(join(REPO_ROOT, "components/ui", file), "utf8");
      expect(primitive, `${file} must reuse the shared header alignment`).toContain("OVERLAY_HEADER_ALIGNMENT_CLASS");
    }

    const dialog = readFileSync(join(REPO_ROOT, "components/ui/dialog.tsx"), "utf8");
    const drawer = readFileSync(join(REPO_ROOT, "components/ui/drawer.tsx"), "utf8");
    const alertDialog = readFileSync(join(REPO_ROOT, "components/ui/alert-dialog.tsx"), "utf8");
    const appCardHeader = readFileSync(join(REPO_ROOT, "components/card/app-card-header.tsx"), "utf8");

    expect(dialog).not.toContain("text-center sm:text-left");
    expect(drawer).not.toContain("drawer-content:text-center");
    expect(alertDialog).not.toContain("place-items-center");
    expect(appCardHeader).toContain("OVERLAY_HEADER_ALIGNMENT_CLASS");
  });

  it("lets every overlay appear and go at once for people who have switched movement off", () => {
    const moving = walkFiles(join(REPO_ROOT, "components/ui"), (path) => /\.tsx$/.test(path)).flatMap((path) =>
      linesThatMoveForEverybody(relative(REPO_ROOT, path), readFileSync(path, "utf8")),
    );

    expect(moving, "Add motion-reduce:animate-none!").toEqual([]);
  });

  it("recognizes an overlay that moves for everybody, also one whose rule against it is too weak", () => {
    const text = [
      '"data-[state=open]:animate-in motion-reduce:animate-none!",',
      '"data-[state=open]:animate-in motion-reduce:animate-none",',
      '"data-[state=open]:animate-in",',
    ].join("\n");
    expect(linesThatMoveForEverybody("overlay.tsx", text)).toEqual(["overlay.tsx:2", "overlay.tsx:3"]);
  });

  it("draws no browser focus outline on programmatically focused containers", () => {
    const globals = readFileSync(join(REPO_ROOT, "styles/globals.css"), "utf8");
    const base = globals.slice(globals.indexOf("@layer base"));
    const rule = base.slice(0, base.indexOf("outline: none;"));
    for (const selector of [
      '[tabindex="-1"]:focus',
      "[data-overlay-surface]:focus",
      "[data-radix-popper-content-wrapper] > :focus",
      '[role="dialog"]:focus',
      "main:focus",
    ])
      expect(rule).toContain(selector);

    for (const [file, slot] of [
      ["dialog.tsx", "dialog-content"],
      ["sheet.tsx", "sheet-content"],
      ["drawer.tsx", "drawer-content"],
      ["alert-dialog.tsx", "alert-dialog-content"],
    ]) {
      const source = readFileSync(join(REPO_ROOT, "components/ui", file), "utf8");
      const content = source.slice(0, source.indexOf(`data-slot="${slot}"`));
      expect(content.slice(content.lastIndexOf("className={cn("))).toMatch(/\boutline-none\b/);
    }
  });

  it("lets pointers reach what a tooltip covers", () => {
    const globals = readFileSync(join(REPO_ROOT, "styles/globals.css"), "utf8");
    const rule = globals.slice(globals.indexOf('[data-radix-popper-content-wrapper]:has(> [data-slot="tooltip-content"])'));
    expect(rule.slice(0, rule.indexOf("}"))).toContain("pointer-events: none;");
    const tooltip = readFileSync(join(REPO_ROOT, "components/ui/tooltip.tsx"), "utf8");
    expect(tooltip).toContain("pointer-events-none");
    expect(tooltip).toContain('data-slot="tooltip-content"');
  });

  it("keeps AppModal actions in the shared top-right action row", () => {
    const sources = sourceFiles().map((absolute) => ({
      file: relative(REPO_ROOT, absolute),
      text: readFileSync(absolute, "utf8"),
    }));
    const found = appModalHeaderActionViolations(sources);
    const appModal = readFileSync(join(REPO_ROOT, "components/modal/app-modal.tsx"), "utf8");
    const appModalAction = readFileSync(join(REPO_ROOT, "components/modal/app-modal-action.tsx"), "utf8");
    const appCardHeader = readFileSync(join(REPO_ROOT, "components/card/app-card-header.tsx"), "utf8");
    const dialog = readFileSync(join(REPO_ROOT, "components/ui/dialog.tsx"), "utf8");
    const drawer = readFileSync(join(REPO_ROOT, "components/ui/drawer.tsx"), "utf8");
    const sheet = readFileSync(join(REPO_ROOT, "components/ui/sheet.tsx"), "utf8");
    const overlayContract = readFileSync(join(REPO_ROOT, "components/ui/overlay-contract.ts"), "utf8");

    expect(
      found,
      `AppModal headers contain titles and metadata only. Pass controls through <AppModal actions={...}>:\n${found.join("\n")}`,
    ).toEqual([]);
    expect(appModal).toContain("actions?: AppModalActions");
    expect(appModalAction).toContain("orderAppModalActions(actions).map((action)");
    expect(appModal).toMatch(
      /<AppModalActionRail\s+actions=\{actions\}\s+className=\{APP_MODAL_ACTION_RAIL_CLASS\}\s+controls=\{props\.controls\?\.node\}\s+\/>/,
    );
    expect(appModalAction).toContain('data-slot="app-modal-actions"');
    expect(appModal).toContain("data-overlay-action-count={hasActions");
    expect(appModal).toContain("data-overlay-actions={hasActions");
    expect(appModalAction).toContain("overlayIconControlClass(variant)");
    expect(appModalAction).toContain('data-slot="app-modal-action"');
    expect(appModalAction).toContain('data-size="icon"');
    expect(appModalAction).toContain("OVERLAY_ACTION_RAIL_CLASS");
    expect(overlayContract).toContain('variant: variant === "destructive" ? "ghostDestructive" : "ghost"');
    expect(overlayContract).toContain('size: "icon-sm"');
    expect(overlayContract).toContain("`absolute ${overlayIconControlClass()}`");
    expect(overlayContract).not.toContain("rounded-xs");
    for (const surface of [dialog, drawer, sheet]) {
      expect(surface).toMatch(/className=\{cn\(\s*OVERLAY_CLOSE_CLASS,/);
      expect(surface).toContain('<span className="sr-only">{t("Common.actions.close")}</span>');
      expect(surface).toContain('<TooltipContent>{t("Common.actions.close")}</TooltipContent>');
    }
    expect(dialog).toContain("OVERLAY_CLOSE_POSITION_CLASS");
    expect(drawer).toContain("OVERLAY_CLOSE_POSITION_CLASS");
    expect(sheet).toContain("OVERLAY_SAFE_CLOSE_POSITION_CLASS");
    expect(appCardHeader).toContain("in-data-[overlay-action-count=1]:pr-24!");
    expect(appCardHeader).toContain("in-data-[overlay-action-count=2]:pr-36!");
    expect(drawer).toContain("group-data-[overlay-actions]/drawer-content:hidden!");

    expect(
      appModalHeaderActionViolations([
        {
          file: "bad.tsx",
          text: "<AppModal><AppCardHeader><h2>Title</h2><Button>Delete</Button></AppCardHeader></AppModal>",
        },
      ]),
    ).toHaveLength(1);
    expect(
      appModalHeaderActionViolations([
        {
          file: "good.tsx",
          text: '<AppModal actions={[{ id: "delete", icon: Trash2, label: "Delete", onClick: remove }]}><AppCardHeader><h2>Title</h2></AppCardHeader></AppModal>',
        },
      ]),
    ).toEqual([]);
  });

  it("reads the title of a window out once", () => {
    const sources = sourceFiles().map((file) => ({ file: relative(REPO_ROOT, file), text: readFileSync(file, "utf8") }));
    const found = windowsWithTwoHeadings(sources);
    const nameless = windowsWithoutTitle(sources);
    expect(
      found,
      `Use AppModalHeading or AppModalTitle with titleInContent instead of a second heading:\n${found.join("\n")}`,
    ).toEqual([]);
    expect(nameless, `titleInContent without a title leaves the window without a name:\n${nameless.join("\n")}`).toEqual([]);

    const card = "<AppCard><h2>{title}</h2></AppCard></AppModal>";
    expect(
      windowsWithTwoHeadings([
        { file: "twice.tsx", text: `<AppModal onClose={() => close()} title={title}>${card}` },
        { file: "once.tsx", text: `<AppModal titleInContent onClose={() => close()} title={title}>${card}` },
        { file: "none.tsx", text: "<AppModal title={title}><AppCard /></AppModal>" },
      ]),
    ).toEqual(["twice.tsx"]);
    expect(
      windowsWithoutTitle([
        { file: "nameless.tsx", text: 'import { AppModal, AppModalTitle } from "../modal";<AppModal titleInContent />' },
        { file: "named.tsx", text: "<AppModal titleInContent><UpsellCard heading={AppModalTitle} /></AppModal>" },
        { file: "read-out.tsx", text: "<AppModal titleInContent><AppModalName>{title}</AppModalName></AppModal>" },
      ]),
    ).toEqual(["nameless.tsx"]);
  });

  it("keeps the scroll chain unbroken between an overlay card and its body", () => {
    // AppCard bounds itself with in-data-overlay-surface:min-h-0/flex-1/overflow-hidden and
    // AppCardBody scrolls with min-h-0/flex-1/overflow-y-auto. Anything rendered between the
    // two is a flex item that must pass the bound along, or the body never receives a height,
    // never scrolls, and its content spills past the surface where nothing can reach it.
    const violations: string[] = [];

    for (const file of sourceFiles()) {
      const text = readFileSync(file, "utf8");
      if (!text.includes("<AppCardBody")) continue;

      // Only a wrapper breaks the chain. Segments rendered inside the body are already bounded by it,
      // so compare against the first AppCardBody: earlier means wrapping, later means nested.
      const bodyAt = text.indexOf("<AppCardBody");

      for (const match of text.matchAll(/<(SegmentedControl|SegmentedControlPanel)(\s[^>]*?)?>/g)) {
        if (match.index === undefined || match.index > bodyAt) continue;

        const attributes = match[2] ?? "";
        if (attributes.includes("min-h-0") && attributes.includes("flex-1")) continue;

        violations.push(`${relative(REPO_ROOT, file)}: <${match[1]}> wraps AppCardBody without min-h-0 flex-1`);
      }
    }

    expect(
      violations,
      `An element between the overlay card and its scrolling body must carry the flex bound:\n${violations.join("\n")}`,
    ).toEqual([]);
  });

  it("keeps the action bar of a side window at the bottom of the window", () => {
    // The bar stands at the lower edge of its card. Only a body that is a flex column hands the card the whole
    // height; otherwise the card is as high as its content, and a message that appears moves the buttons.
    const violations = sourceFiles().flatMap((file) =>
      sideWindowsWithMovingActions(relative(REPO_ROOT, file), readFileSync(file, "utf8")),
    );

    expect(
      violations,
      `A side window with a card needs bodyClassName="flex flex-col overflow-hidden px-0":\n${violations.join("\n")}`,
    ).toEqual([]);

    const sideWindow = (attributes: string) =>
      `<AppModal\n  open\n  sheet\n  onClose={() => close()}\n  ${attributes}\n>\n  <AppCard>`;
    expect(sideWindowsWithMovingActions("bad.tsx", sideWindow('bodyClassName="px-0"'))).toEqual(["bad.tsx"]);
    expect(sideWindowsWithMovingActions("bad.tsx", sideWindow("title={title}"))).toEqual(["bad.tsx"]);
    expect(
      sideWindowsWithMovingActions("good.tsx", sideWindow('bodyClassName="flex flex-col overflow-hidden px-0"')),
    ).toEqual([]);
  });

  it("never nests a shared footer inside another overlay footer", () => {
    // FormFooterActions renders its own AppCardFooter, so wrapping it in one applies p-6 pt-0 twice
    // and the drawer and sheet safe-area inset twice, both of which are in-* descendant
    // variants that match at any depth. It also leaves a bare padded strip for a reader whose
    // FormFooterActions returns null. The footer belongs beside AppCardBody, not around FormFooterActions.
    const violations = nestedOverlayFooterViolations(
      sourceFiles().map((file) => ({ file: relative(REPO_ROOT, file), text: readFileSync(file, "utf8") })),
    );

    expect(
      violations,
      `A component that renders its own AppCardFooter must not be wrapped in one:\n${violations.join("\n")}`,
    ).toEqual([]);

    // The probe lives here rather than in a fixture file, because sourceFiles() walks __tests__.
    expect(
      nestedOverlayFooterViolations([
        { file: "bad.tsx", text: "<AppCardFooter>\n  <FormFooterActions store={s} />\n</AppCardFooter>" },
      ]),
    ).toHaveLength(1);
    expect(nestedOverlayFooterViolations([{ file: "good.tsx", text: "<FormFooterActions store={s} />" }])).toHaveLength(
      0,
    );
  });

  it("keeps delegated sheet card footers above the bottom safe area", () => {
    const appCardFooter = readFileSync(join(REPO_ROOT, "components/card/app-card-footer.tsx"), "utf8");

    expect(appCardFooter).toContain("in-data-[overlay-surface=sheet]:pb-[calc(1.5rem+var(--safe-bottom))]");
  });

  it("keeps task-overlay headers and action footers divider-free", () => {
    const entityDetail = readFileSync(
      join(REPO_ROOT, "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-editor-content.tsx"),
      "utf8",
    );
    const responsiveOverlay = readFileSync(join(REPO_ROOT, "components/modal/responsive-overlay.tsx"), "utf8");
    const footerViolations = sourcePatternViolations(OVERLAY_FOOTER_DIVIDER);

    expect(
      footerViolations,
      `Overlay action footers stay visually continuous with their surface:\n${footerViolations.join("\n")}`,
    ).toEqual([]);
    expect(entityDetail).not.toMatch(/<AppCardFooter[^>]*\bborder-(?:t|b)\b/);
    expect(responsiveOverlay).not.toMatch(/<PopoverHeader[^>]*\bborder-b\b/);

    for (const [file, functionName] of SHARED_OVERLAY_FOOTERS) {
      const source = functionSource(file, functionName);
      expect(source, `${functionName} must exist in ${file}`).not.toBe("");
      expect(source, `${functionName} must not add an internal divider`).not.toMatch(/\bborder-(?:t|b)\b/);
    }
  });

  it("pins focus return for controlled overlays without primitive triggers", () => {
    const hook = readFileSync(join(REPO_ROOT, "components/ui/use-overlay-focus-return.ts"), "utf8");
    const focusTarget = readFileSync(join(REPO_ROOT, "components/ui/overlay-focus-target.ts"), "utf8");

    expect(hook).toContain("openRef.current = open");
    expect(hook).toContain("previousOpenRef.current = open");
    expect(hook).toContain("capturedRef.current");
    expect(hook).toContain("usableOverlayFocusTarget(document.activeElement)");
    expect(hook).toContain("if (openRef.current === true) return");
    expect(hook).toContain("generationRef.current !== generation");
    expect(hook).not.toContain("addEventListener(");

    expect(focusTarget).toContain("WeakRef<HTMLElement>");
    expect(focusTarget).toContain("document.getElementById(target.id)");
    expect(focusTarget).toContain("candidate.getClientRects().length === 0");
    expect(focusTarget).toContain("[data-overlay-surface][data-state='closed']");
    expect(focusTarget).toContain("element.focus({ preventScroll: true })");

    const recordSheet = readFileSync(
      join(REPO_ROOT, "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-editor.tsx"),
      "utf8",
    );
    expect(recordSheet).toContain("focusReturnTarget={store.focusReturnTarget}");
    expect(recordSheet).toContain("focusReturnFallback={store.focusReturnFallback}");

    const appSidebar = readFileSync(join(REPO_ROOT, "app/components/app-sidebar.tsx"), "utf8");
    expect(appSidebar).toContain("globalSearchModalStore.openFrom(invoker");
    expect(appSidebar).toContain("sendFeedback(invoker");
    expect(readFileSync(join(REPO_ROOT, "app/components/navigation/use-account-actions.ts"), "utf8")).toContain(
      "feedbackModalStore.openFrom(invoker",
    );
    expect(appSidebar).toContain('document.getElementById("sidebar-trigger")');

    const missing = CONTROLLED_FOCUS_RETURN_SURFACES.filter(
      (file) => !readFileSync(join(REPO_ROOT, file), "utf8").includes("useOverlayFocusReturn("),
    );

    expect(missing, `Controlled overlays missing focus return:\n${missing.join("\n")}`).toEqual([]);
  });

  it("defines the overlay tokens exactly once", () => {
    const css = readFileSync(join(REPO_ROOT, "styles/globals.css"), "utf8");

    for (const token of ["--viewport-block", "--overlay-block-budget", "--sheet-block-budget"])
      expect(css).toContain(`${token}:`);

    expect(css).toContain("@supports (height: 1dvh)");
  });

  it("sees the expected overlay surface", () => {
    expect(LINES.length).toBeGreaterThan(20000);
    expect(LINES.some((line) => line.file === "components/ui/dialog.tsx")).toBe(true);
    expect(LINES.some((line) => isFixedFloatingSurface(line.text))).toBe(true);
    expect(LINES.some((line) => line.text.includes("--radix-popover-content-available-width"))).toBe(true);
  });

  it("keeps the fixed-surface allowlist free of stale entries", () => {
    const stale = [...FIXED_SURFACE_ALLOWLIST].filter(
      (file) => !LINES.some((line) => line.file === file && isFixedFloatingSurface(line.text)),
    );

    expect(stale, `No longer a raw fixed surface, drop from the allowlist:\n${stale.join("\n")}`).toEqual([]);
  });

  it("detects the contract violations in synthetic sources", () => {
    const probe = [
      `const a = "max-h-[90vh] flex";`,
      `const b = "h-screen";`,
      `const c = "fixed z-50 rounded-md";`,
      `const d = "absolute inset-x-0 top-full z-50";`,
      `const e = "max-h-(--overlay-block-budget)";`,
      `const f = "padding-top: env(safe-area-inset-top)";`,
      `const prose = "the layout is fixed and the height is one screen";`,
      `const g = 'z-[60] rounded-md fixed';`,
      "const h = `bottom-full absolute ${className}`;",
      `const i = "md:fixed z-(--layer)";`,
      `const j = "absolute top-1/2 left-0";`,
    ];

    expect(probe.filter((line) => LEGACY_VIEWPORT_UNIT.test(line))).toEqual([probe[0], probe[1]]);
    expect(probe.filter((line) => isFixedFloatingSurface(line))).toEqual([probe[2], probe[7], probe[9]]);
    expect(probe.filter((line) => isDetachedAbsolutePanel(line))).toEqual([probe[3], probe[8]]);
    expect(probe.filter((line) => RAW_SAFE_AREA.test(line))).toEqual([probe[5]]);
  });
});
