import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  PAGE_SOURCES,
  PRODUCT_SOURCES,
  type Allowlist,
  type Finding,
  type SourceFile,
  attributesOf,
  enforce,
  expectNoFindings,
  finding,
  patternFindings,
  placesOf,
  sourceFromText,
  tagNameOf,
  visit,
} from "./design-system-scan";
import { unreviewedExceptionAdditions } from "./exception-membership";
import { openPlacesOfPublicPages } from "./open-places";
import { REPO_SCAN_TIMEOUT_MS } from "./walk";

const LIST_ICON_FACTORY = "recordTypeIcon";
const LIST_ICON_COMPONENTS = new Set(["RecordTypeGlyph", "RecordChipIcon"]);
const ACCENT_TILE = /\b(?:bg|text|ring|border)-primary\b/;

function listIconVariables(source: SourceFile) {
  const names = new Set<string>();
  visit(source.ast, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText(source.ast) === LIST_ICON_FACTORY
    )
      names.add(node.name.text);
  });
  return names;
}

function classNameOf(node: ts.Node, source: SourceFile) {
  if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return "";
  const attribute = attributesOf(node).properties.find(
    (property) => ts.isJsxAttribute(property) && property.name.getText(source.ast) === "className",
  );
  return attribute?.getText(source.ast) ?? "";
}

function enclosingElement(node: ts.Node) {
  for (let parent = node.parent; parent; parent = parent.parent)
    if (ts.isJsxElement(parent) && parent.openingElement !== node) return parent;
  return undefined;
}

function accentedListIconFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    const iconNames = new Set([...listIconVariables(source), ...LIST_ICON_COMPONENTS]);
    visit(source.ast, (node) => {
      const tag = tagNameOf(node);
      if (!tag || !iconNames.has(tag)) return;
      const element = ts.isJsxElement(node) ? node.openingElement : node;
      const parent = enclosingElement(element);
      const classes = `${classNameOf(node, source)} ${parent ? classNameOf(parent, source) : ""}`;
      if (ACCENT_TILE.test(classes))
        findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });
  }

  return findings;
}

describe("rule 28: list icons in the plain sidebar style", () => {
  it("never puts a list icon on a primary-colored tile or tints it with the primary color", () => {
    expectNoFindings(accentedListIconFindings(PRODUCT_SOURCES));
  });

  it("recognizes a tinted list icon tile", () => {
    const source = sourceFromText(
      "tile.tsx",
      'const Icon = recordTypeIcon(icon);\nconst a = <span className="bg-primary/10"><Icon /></span>;\nconst b = <span className="text-muted-foreground"><Icon /></span>;',
    );
    expect(accentedListIconFindings([source]).map(({ line }) => line)).toEqual([2]);
  });
});

const BLUR = /\b(?:backdrop-)?blur(?:-[\w[\].]+)?\b/;
const MOTION = /\b(?:animate-|transition\b|transition-)/;

function animatedBlurFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!ts.isStringLiteralLike(node)) return;
      const classes = node.text.split(/\s+/).map((name) => name.replace(/^[\w-]+(?:\[[^\]]*\])?:/g, ""));
      const blurred = classes.some((name) => BLUR.test(name) && !name.endsWith("-none"));
      if (blurred && MOTION.test(node.text)) findings.push(finding(source, node.getStart(source.ast), node.text));
    });

  return findings;
}

describe("rule 12: overlays never animate a blur", () => {
  it("never combines a blur or backdrop blur with an animation or transition on one element", () => {
    expect(openPlacesOfPublicPages("animated-blurs", placesOf(animatedBlurFindings(PAGE_SOURCES)))).toEqual([]);
  });

  it("recognizes an animated blur and ignores a static one", () => {
    const source = sourceFromText(
      "overlay.tsx",
      'const a = "fixed inset-0 backdrop-blur-[2px] data-[state=open]:animate-in";\nconst b = "sticky backdrop-blur-md";\nconst c = "backdrop-blur-none animate-in";',
    );
    expect(animatedBlurFindings([source]).map(({ line }) => line)).toEqual([1]);
  });
});

const LOCAL_FILTER_UI = /\bRecordWidget(?:Field|Related)Filters\b|["'`]RecordWidgets\.(?:add|remove)Filter["'`]/;

describe("rule 32: one filter design everywhere", () => {
  it("builds view, widget, routine and activity filters only with the shared Filters palette", () => {
    expectNoFindings(patternFindings(PRODUCT_SOURCES, LOCAL_FILTER_UI));
  });
});

const FOCUS_TARGET_OWNER = "components/focus/focus-target.ts";
const HAND_BUILT_FOCUS_LINK = /[?&]focus=/;

function handBuiltFocusLinkFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    if (source.file === FOCUS_TARGET_OWNER) continue;
    visit(source.ast, (node) => {
      if (!ts.isStringLiteralLike(node) && !ts.isTemplateLiteralToken(node) && !ts.isTemplateHead(node)) return;
      if (HAND_BUILT_FOCUS_LINK.test(node.text))
        findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });
  }

  return findings;
}

describe("rule 36: one open-and-highlight mechanism", () => {
  it("builds and reads ?focus= links only through focus-target.ts", () => {
    expectNoFindings(handBuiltFocusLinkFindings(PRODUCT_SOURCES));
  });

  it("recognizes a hand-built focus link in a string and a template", () => {
    const source = sourceFromText(
      "link.ts",
      'const a = "/configure?focus=field:1";\nconst b = `${path}?focus=${focus}`;',
    );
    expect(handBuiltFocusLinkFindings([source]).map(({ line }) => line)).toEqual([1, 2]);
  });
});

const ROW_MENU_PLUMBING = "components/data-view/";
const ROW_MENU_COMPONENT = "RowActions";
const ROW_MENU_OWNER = "components/data-view/row-actions.tsx";
const ROW_MENU_ITEMS = ["RecordModel.openDetails", "Common.actions.delete"];

function ownRowMenuFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    if (source.file.startsWith(ROW_MENU_PLUMBING) || source.text.includes(`<${ROW_MENU_COMPONENT}`)) continue;
    visit(source.ast, (node) => {
      if (ts.isJsxAttribute(node) && ["rowActions", "cardActions"].includes(node.name.getText(source.ast)))
        findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });
  }

  return findings;
}

function rowMenuItemLabels(source: SourceFile) {
  const labels: string[] = [];
  visit(source.ast, (node) => {
    if (tagNameOf(node) !== "DropdownMenuItem") return;
    const key = /\bt\(\s*"([^"]+)"/.exec(node.getText(source.ast));
    if (key) labels.push(key[1]);
  });
  return labels;
}

const TABLE_TAGS = new Set(["DataViewContent", "OperatorListPage"]);

const DELETE_CAPABILITY = /\bdelete[A-Z]\w*|\buseDeleteConfirmation\b|["'`]Common\.actions\.delete["'`]/;

function surfaceStem(file: string) {
  const name = file.slice(file.lastIndexOf("/") + 1).replace(/-page-view\.tsx$/, "");
  return `${file.slice(0, file.lastIndexOf("/") + 1)}${name.replace(/(?:ies|s)$/, "")}`;
}

function surfaceOffersDeletion(source: SourceFile, sources: SourceFile[]) {
  const stem = surfaceStem(source.file);
  return sources.some(
    ({ file, text }) => (file === source.file || file.startsWith(stem)) && DELETE_CAPABILITY.test(text),
  );
}

function tablesWithoutRowMenuFindings(sources: SourceFile[], surfaces: SourceFile[] = sources) {
  const findings: Finding[] = [];

  for (const source of sources) {
    if (source.file.startsWith(ROW_MENU_PLUMBING) || !surfaceOffersDeletion(source, surfaces)) continue;
    visit(source.ast, (node) => {
      if ((!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) || !TABLE_TAGS.has(tagNameOf(node) ?? ""))
        return;
      const hasRowMenu = attributesOf(node).properties.some(
        (property) => ts.isJsxAttribute(property) && property.name.getText(source.ast) === "rowActions",
      );
      if (!hasRowMenu) findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });
  }

  return findings;
}

const TABLE_ROW_MENU_EXEMPTIONS: Allowlist = {
  "app/[locale]/(protected)/w/[workspace]/operator/components/users/operator-users-page-view.tsx":
    "internal back-office surface with its own guarded flows, not customer UI",
  "app/[locale]/(protected)/w/[workspace]/operator/components/workspaces/operator-workspaces-page-view.tsx":
    "internal back-office surface with its own guarded flows, not customer UI",
};

describe("I2 round 3 and rule 59: row click opens, every table has the row menu with Open details and Delete", () => {
  it("builds every table row and card menu with the shared row actions", () => {
    expectNoFindings(ownRowMenuFindings(PRODUCT_SOURCES));
  });

  it("gives every table the shared row menu (rule 59)", () => {
    enforce(tablesWithoutRowMenuFindings(PRODUCT_SOURCES), TABLE_ROW_MENU_EXEMPTIONS);
  });

  it("offers only Open details and Delete in the shared row menu", () => {
    const owner = PRODUCT_SOURCES.find(({ file }) => file === ROW_MENU_OWNER);
    expect(owner).toBeDefined();
    expect(rowMenuItemLabels(owner!)).toEqual(ROW_MENU_ITEMS);
  });

  it("recognizes a table with its own row menu", () => {
    const source = sourceFromText(
      "table.tsx",
      "const a = <DataViewContent rowActions={(row) => <Menu row={row} />} />;",
    );
    expect(ownRowMenuFindings([source]).map(({ line }) => line)).toEqual([1]);
  });

  it("recognizes a table without a row menu", () => {
    const source = sourceFromText(
      "settings.tsx",
      'const a = <DataViewContent columns={columns} />;\nconst b = <DataViewContent rowActions={menu} />;\nt("Common.actions.delete");',
    );
    expect(tablesWithoutRowMenuFindings([source]).map(({ line }) => line)).toEqual([1]);
  });

  it("requires the row menu only on surfaces that delete rows", () => {
    const table = "const a = <DataViewContent columns={columns} />;";
    const readOnlyLog = sourceFromText("x/audit/audit-log-page-view.tsx", table);
    const logModal = sourceFromText("x/audit/audit-log-modal.tsx", "const close = () => store.close();");
    const deletable = sourceFromText("x/users/team-users-page-view.tsx", table);
    const userModal = sourceFromText(
      "x/users/team-user-modal.tsx",
      "const { showConfirmation } = useDeleteConfirmation();",
    );
    const surfaces = [readOnlyLog, logModal, deletable, userModal];
    expect(tablesWithoutRowMenuFindings([readOnlyLog, deletable], surfaces).map(({ file }) => file)).toEqual([
      "x/users/team-users-page-view.tsx",
    ]);
  });
});

const CHIP_TAGS = new Set(["AppChip", "ClickableChip"]);
const CHIP_OWNER_DIRECTORY = "components/chip/";
const NON_COLOR_CHIP_VARIANTS = new Set(["outline", "ghost", "link"]);

function chipAttribute(node: ts.JsxElement | ts.JsxSelfClosingElement, name: string) {
  return attributesOf(node).properties.find(
    (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name,
  );
}

function nonStandardChipFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    if (source.file.startsWith(CHIP_OWNER_DIRECTORY)) continue;
    visit(source.ast, (node) => {
      if ((!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) || !CHIP_TAGS.has(tagNameOf(node) ?? ""))
        return;
      const size = chipAttribute(node, "size");
      const sizeValue = size?.initializer;
      const customSize = size && !(sizeValue && ts.isStringLiteral(sizeValue) && sizeValue.text === "sm");
      const variant = chipAttribute(node, "variant");
      let nonColorVariant = false;
      if (variant?.initializer)
        visit(variant.initializer, (part) => {
          if (ts.isStringLiteralLike(part) && NON_COLOR_CHIP_VARIANTS.has(part.text)) nonColorVariant = true;
        });
      if (customSize || nonColorVariant)
        findings.push(finding(source, node.getStart(source.ast), (size ?? variant)!.getText(source.ast)));
    });
  }

  return findings;
}

const NON_STANDARD_CHIP_ALLOWLIST: Allowlist = {
  "app/[locale]/(protected)/w/[workspace]/inbox/components/thread-settings.tsx":
    "the thread settings control is a toolbar button styled as a chip; its owner decides between chip and Button",
};

describe("F14a: chips use the standard size and set a variant only for a color", () => {
  it("never gives a chip a custom size or a non-color variant outside the shared chip components", () => {
    enforce(nonStandardChipFindings(PRODUCT_SOURCES), NON_STANDARD_CHIP_ALLOWLIST);
  });

  it("recognizes a custom chip size and an outline chip and allows colors", () => {
    const source = sourceFromText(
      "chips.tsx",
      [
        'const a = <AppChip size="md">A</AppChip>;',
        'const b = <ClickableChip variant="outline">B</ClickableChip>;',
        'const c = <AppChip variant={done ? "success" : "secondary"}>C</AppChip>;',
        'const d = <AppChip size="sm" variant={option.color}>D</AppChip>;',
        'const e = <AppChip variant={muted ? "outline" : "secondary"}>E</AppChip>;',
      ].join("\n"),
    );
    expect(nonStandardChipFindings([source]).map(({ line }) => line)).toEqual([1, 2, 5]);
  });
});

const INLINE_FIELD_SURFACE = "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-inline-field.tsx";
const VALUE_SURFACES = [
  "components/data-view/",
  "components/chip/",
  "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-cell.tsx",
  "components/records/record-value.tsx",
  INLINE_FIELD_SURFACE,
  "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/records-page-view.tsx",
];
const HINT_ICONS = new Set(["Pencil", "PencilLine", "SquarePen", "Lock", "LockKeyhole"]);
const HINT_SLOT = /["'`][^"'`]*\bsize-6\b[^"'`]*\bopacity-0\b[^"'`]*["'`]/;

function isEmptyValuePencil(source: SourceFile, icon: ts.ImportSpecifier) {
  if (source.file !== INLINE_FIELD_SURFACE || icon.name.text !== "Pencil" || icon.propertyName) return false;
  let emptyOnly = true;
  visit(source.ast, (node) => {
    if (!ts.isIdentifier(node) || node.text !== "Pencil" || node.parent === icon) return;
    let owner: ts.Node | undefined = node.parent;
    while (owner && !ts.isFunctionDeclaration(owner)) owner = owner.parent;
    if (!owner || owner.name?.text !== "EmptyValueTarget") emptyOnly = false;
  });
  return emptyOnly;
}

function inlineHintFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    if (!VALUE_SURFACES.some((surface) => source.file.startsWith(surface))) continue;
    findings.push(...patternFindings([source], HINT_SLOT));
    visit(source.ast, (node) => {
      if (
        ts.isImportSpecifier(node) &&
        HINT_ICONS.has(node.name.text) &&
        ts.isImportDeclaration(node.parent.parent.parent) &&
        (node.parent.parent.parent.moduleSpecifier as ts.StringLiteral).text === "lucide-react" &&
        !isEmptyValuePencil(source, node)
      )
        findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });
  }

  return findings;
}

describe("rule 64: values are the edit target, without reserved hint slots", () => {
  it("keeps pencil and lock hints and reserved hint slots out of rows, cards and value renderers", () => {
    expectNoFindings(inlineHintFindings(PRODUCT_SOURCES));
  });

  it("recognizes a pencil hint and a reserved hint slot", () => {
    const source = sourceFromText(
      "components/data-view/cell.tsx",
      'import { Pencil } from "lucide-react";\nconst HINT = "inline-flex size-6 opacity-0 group-hover/row:opacity-100";',
    );
    expect(inlineHintFindings([source]).map(({ line }) => line)).toEqual([2, 1]);
  });

  it("allows the pencil only in the shared empty-field control, without reserving a hint slot", () => {
    const empty = 'import { Pencil } from "lucide-react";\nfunction EmptyValueTarget() { return <Pencil />; }';
    expect(inlineHintFindings([sourceFromText(INLINE_FIELD_SURFACE, empty)])).toEqual([]);
    expect(inlineHintFindings([sourceFromText("components/data-view/cell.tsx", empty)])).toHaveLength(1);
    expect(
      inlineHintFindings([sourceFromText(INLINE_FIELD_SURFACE, `${empty}\nconst value = <Pencil />;`)]),
    ).toHaveLength(1);
    expect(
      inlineHintFindings([sourceFromText(INLINE_FIELD_SURFACE, empty.replaceAll("Pencil", "Lock"))]),
    ).toHaveLength(1);
    expect(
      inlineHintFindings([sourceFromText(INLINE_FIELD_SURFACE, `${empty}\nconst HINT = "size-6 opacity-0";`)]),
    ).toHaveLength(1);
  });
});

const REVEAL_OWNER = "components/ui/item-actions.tsx";
const HAND_BUILT_REVEAL =
  /["'`][^"'`]*\bopacity-0\b[^"'`]*\bgroup-(?:hover|focus-within)\/[\w-]+:opacity-100\b[^"'`]*["'`]/;
const HAND_BUILT_REVEAL_ALLOWLIST: Allowlist = {
  "components/data-view/column-resize-handle.tsx": "a resize handle widens and stays visible for coarse pointers",
  "components/data-view/row-actions.tsx": "the table row menu surface follows the item-actions group",
  "components/layout/resizable-panels.tsx": "a resize handle stays visible while resizing and for coarse pointers",
};

function handBuiltRevealFindings(sources: SourceFile[]) {
  return patternFindings(
    sources.filter(({ file }) => file !== REVEAL_OWNER),
    HAND_BUILT_REVEAL,
  );
}

describe("rule 19: one reveal-on-hover utility", () => {
  it("reveals hover affordances only through ITEM_REVEAL_CLASS and ITEM_REVEAL_GROUP_CLASS", () => {
    enforce(handBuiltRevealFindings(PRODUCT_SOURCES), HAND_BUILT_REVEAL_ALLOWLIST);
  });

  it("recognizes a hand-built reveal and ignores the shared class", () => {
    const source = sourceFromText(
      "components/data-view/cell.tsx",
      'const a = "opacity-0 transition-opacity group-hover/row:opacity-100";\nconst b = cn(ITEM_REVEAL_CLASS, "size-7");',
    );
    expect(handBuiltRevealFindings([source]).map(({ line }) => line)).toEqual([1]);
  });
});

const SPINNER_OWNER = "components/ui/spinner.tsx";

function handBuiltSpinnerFindings(sources: SourceFile[]) {
  return patternFindings(
    sources.filter(({ file }) => file !== SPINNER_OWNER),
    /\banimate-spin\b/,
  );
}

describe("one turning circle", () => {
  it("turns only through Spinner, ButtonSpinner and SPIN_CLASS, which stand still for less motion", () => {
    expectNoFindings(handBuiltSpinnerFindings(PAGE_SOURCES));
  });

  it("recognizes a circle that is turned by hand", () => {
    const source = sourceFromText(
      "components/data-view/cell.tsx",
      'const a = <ButtonSpinner className="size-4" />;\nconst b = <Loader2 className="size-4 animate-spin" />;',
    );
    expect(handBuiltSpinnerFindings([source]).map(({ line }) => line)).toEqual([2]);
  });
});

describe("exception membership against the review base", () => {
  it(
    "adds no exception members beyond the review base and the reviewed additions",
    () => {
      expect(unreviewedExceptionAdditions("design-unification.test.ts")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
