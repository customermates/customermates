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
  formatFindings,
  importFindings,
  importsFrom,
  isPublicSource,
  patternFindings,
  placesOf,
  resolvedSpecifier,
  sourceFromText,
  tagNameOf,
  visit,
} from "./design-system-scan";
import { unreviewedExceptionAdditions } from "./exception-membership";
import { openPlaces, openPlacesOfPublicPages } from "./open-places";
import { REPO_SCAN_TIMEOUT_MS } from "./walk";

function sourcesExcept(owners: ReadonlySet<string>, sources = PRODUCT_SOURCES) {
  return sources.filter(({ file }) => !owners.has(file));
}

const linesOf = (findings: Finding[]) => findings.map(({ line }) => line);

const PRIMITIVE_PACKAGE = /^(?:radix-ui|@radix-ui\/.+|cmdk|vaul)$/;

function primitiveFindings(sources: SourceFile[], isMeant: (names: string[], specifier: string) => boolean) {
  return importsFrom(sources, PRIMITIVE_PACKAGE)
    .filter(({ names, specifier }) => isMeant(names, specifier))
    .map(({ file, line, names, specifier }) => ({
      file,
      line,
      snippet: `import { ${names.join(", ")} } from ${specifier}`,
    }));
}

const TABS_OWNERS = new Set(["components/ui/segmented-control.tsx"]);
const takesTabs = (names: string[], specifier: string) =>
  specifier === "@radix-ui/react-tabs" || names.includes("Tabs");

describe("rule 57: sections and segments instead of tab bars", () => {
  it("imports the Radix Tabs primitive only inside the shared segmented control", () => {
    expectNoFindings(primitiveFindings(sourcesExcept(TABS_OWNERS, PAGE_SOURCES), takesTabs));
  });
});

const PRIMITIVE_OWNER_PREFIX = "components/ui/";
const PRIMITIVE_HELPERS_OUTSIDE_UI = new Set(["VisuallyHidden"]);

const RADIX_PRIMITIVE_ALLOWLIST: Allowlist = {
  "app/[locale]/(protected)/onboarding/wizard/components/setup/setup-choice-chips.tsx":
    "onboarding setup chips built on the raw Radix checkbox and radio group",
};

const takesMoreThanHelpers = (names: string[]) =>
  names.length === 0 || names.some((name) => !PRIMITIVE_HELPERS_OUTSIDE_UI.has(name));

describe("primitives in components/ui", () => {
  it("imports radix-ui, cmdk and vaul only inside components/ui, apart from VisuallyHidden", () => {
    const sources = PAGE_SOURCES.filter(({ file }) => !file.startsWith(PRIMITIVE_OWNER_PREFIX));

    enforce(primitiveFindings(sources, takesMoreThanHelpers), RADIX_PRIMITIVE_ALLOWLIST);
  });

  it("recognizes a primitive in every way a file can take it", () => {
    const source = sourceFromText(
      "chips.tsx",
      [
        'import { Slot, VisuallyHidden } from "radix-ui";',
        'import * as Dialog from "@radix-ui/react-dialog";',
        'export { Drawer } from "vaul";',
        'const Command = lazy(() => import("cmdk"));',
        'import { VisuallyHidden as Hidden } from "radix-ui";',
        'import { Button } from "@/components/ui/button";',
      ].join("\n"),
    );
    expect(linesOf(primitiveFindings([source], takesMoreThanHelpers))).toEqual([1, 2, 3, 4]);
  });
});

const OVERLAY_PRIMITIVE_OWNER_PREFIXES = ["components/ui/", "components/modal/"];

describe("rules 31 and 35: dialogs and drawers through the shared overlay components", () => {
  it("imports the raw dialog, drawer and sheet primitives only inside the shared overlay components", () => {
    const sources = PAGE_SOURCES.filter(
      ({ file }) => !OVERLAY_PRIMITIVE_OWNER_PREFIXES.some((prefix) => file.startsWith(prefix)),
    );
    const findings = importFindings(sources, /\/components\/ui\/(?:dialog|drawer|sheet)$/);

    expect(openPlacesOfPublicPages("raw-overlays", placesOf(findings))).toEqual([]);
  });
});

const ACTION_TAGS = new Set([
  "Button",
  "IconButton",
  "DropdownMenuItem",
  "ContextMenuItem",
  "CommandItem",
  "AlertDialogAction",
  "RowAction",
]);

const DELETE_LABEL = /\bt\(\s*["'`][\w.]*\.(?:\w*D|d)elete\w*["'`]/;
const TRASH_ICON = /<Trash\w*\b|\bicon[:=]\s*\{?\s*Trash\w*\b/;
const NAVIGATION = /\bhref=/;
const DESTRUCTIVE_VARIANT = /[dD]estructive/;

function isDeleteAction(text: string) {
  return TRASH_ICON.test(text) || DELETE_LABEL.test(text);
}

function isActionElement(node: ts.Node): node is ts.JsxElement | ts.JsxSelfClosingElement {
  const tag = tagNameOf(node);
  return tag !== undefined && ACTION_TAGS.has(tag);
}

function containsNestedDeleteAction(source: SourceFile, node: ts.Node) {
  let nested = false;
  node.forEachChild((child) =>
    visit(child, (descendant) => {
      if (isActionElement(descendant) && isDeleteAction(descendant.getText(source.ast))) nested = true;
    }),
  );
  return nested;
}

function objectProperty(node: ts.ObjectLiteralExpression, name: string) {
  return node.properties.find(
    (property) =>
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
      property.name.getText() === name,
  );
}

function isAlwaysDestructive(expression: ts.Expression | undefined): boolean {
  if (!expression) return false;
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression))
    return isAlwaysDestructive(expression.expression);
  if (ts.isConditionalExpression(expression))
    return isAlwaysDestructive(expression.whenTrue) && isAlwaysDestructive(expression.whenFalse);
  return ts.isStringLiteralLike(expression) && DESTRUCTIVE_VARIANT.test(expression.text);
}

function variantExpression(node: ts.Node) {
  if (isActionElement(node)) {
    const attribute = attributesOf(node).properties.find(
      (property) => ts.isJsxAttribute(property) && property.name.getText() === "variant",
    );
    if (!attribute || !ts.isJsxAttribute(attribute) || !attribute.initializer) return undefined;
    return ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer;
  }
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const variant = objectProperty(node, "variant");
  return variant && ts.isPropertyAssignment(variant) ? variant.initializer : undefined;
}

function hasDestructiveVariant(node: ts.Node) {
  return isAlwaysDestructive(variantExpression(node));
}

function isActionDescriptor(node: ts.Node): node is ts.ObjectLiteralExpression {
  return (
    ts.isObjectLiteralExpression(node) &&
    objectProperty(node, "icon") !== undefined &&
    (objectProperty(node, "onClick") !== undefined || objectProperty(node, "onSelect") !== undefined)
  );
}

function destructiveActionFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!isActionElement(node) && !isActionDescriptor(node)) return;
      const text = node.getText(source.ast);
      if (!isDeleteAction(text) || NAVIGATION.test(text)) return;
      if (hasDestructiveVariant(node) || containsNestedDeleteAction(source, node)) return;
      findings.push(finding(source, node.getStart(source.ast), text));
    });

  return findings;
}

describe("rule 54: delete actions use the destructive variant", () => {
  it("marks every delete button, menu item and header action as destructive", () => {
    expectNoFindings(destructiveActionFindings(PRODUCT_SOURCES));
  });
});

const TOP_BAR_HOOKS = new Set(["useSetTopBarActions", "useSetTopBarActionsOverride"]);
const RAW_TOP_BAR_CONTROL = /<(?:Button|button|IconButton)\b/;
const PAGE_COMPONENT_SPECIFIER = /^@\/app\/\[locale\]\//;

function declaredInitializer(scope: ts.Node, name: string): ts.Expression | undefined {
  const statements = ts.isSourceFile(scope) || ts.isBlock(scope) ? scope.statements : [];
  for (const statement of statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name) return declaration.initializer;
  }
  return undefined;
}

function resolvedTopBarNode(argument: ts.Expression): ts.Expression | undefined {
  if (!ts.isIdentifier(argument)) return argument;
  for (let scope: ts.Node | undefined = argument.parent; scope; scope = scope.parent) {
    const initializer = declaredInitializer(scope, argument.text);
    if (initializer) return initializer;
  }
  return undefined;
}

function sourceOfFile(file: string) {
  return PRODUCT_SOURCES.find((candidate) => candidate.file === file);
}

function pageComponentSource(source: SourceFile, tag: string): string | undefined {
  for (const statement of source.ast.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === tag) return statement.getText(source.ast);
    if (
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some((d) => d.name.getText(source.ast) === tag)
    )
      return statement.getText(source.ast);
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings) || !bindings.elements.some((element) => element.name.text === tag))
      continue;
    const specifier = resolvedSpecifier(source, statement.moduleSpecifier.text);
    if (!PAGE_COMPONENT_SPECIFIER.test(specifier)) return undefined;
    const base = specifier.slice(2);
    return (sourceOfFile(`${base}.tsx`) ?? sourceOfFile(`${base}.ts`))?.text;
  }
  return undefined;
}

function rendersRawTopBarControl(source: SourceFile, node: ts.Expression) {
  if (RAW_TOP_BAR_CONTROL.test(node.getText(source.ast))) return true;
  let found = false;
  visit(node, (child) => {
    const tag = tagNameOf(child);
    if (!tag || !/^[A-Z]/.test(tag) || found) return;
    const component = pageComponentSource(source, tag);
    if (component && RAW_TOP_BAR_CONTROL.test(component)) found = true;
  });
  return found;
}

function topBarFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!ts.isCallExpression(node) || !TOP_BAR_HOOKS.has(node.expression.getText(source.ast))) return;
      const [argument] = node.arguments;
      if (!argument) return;
      const resolved = resolvedTopBarNode(argument);
      if (!resolved || rendersRawTopBarControl(source, resolved))
        findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });

  return findings;
}

describe("rules 5, 6 and 58: top-bar actions and view chips through their shared components", () => {
  it("builds every top-bar action node from DataViewToolbar or the shared top-bar action buttons", () => {
    expectNoFindings(topBarFindings(PRODUCT_SOURCES));
  });

  it("renders saved-view chips only through the shared views rail", () => {
    const sources = PRODUCT_SOURCES.filter(({ file }) => !file.startsWith("components/data-view/views/"));
    const findings = [
      ...importFindings(sources, /\/components\/data-view\/views\/view-chip$/),
      ...patternFindings(sources, /\bVIEW_(?:TAB|TAB_ACTIVE|SURFACE)_CLASS\b|\bdata-view-chip\b/),
    ];

    expectNoFindings(findings);
  });
});

const VALUE_FORMAT =
  /\bIntl\.(?:DateTimeFormat(?!\(\)\.resolvedOptions)|NumberFormat|RelativeTimeFormat)\b|\.toLocale(?:Date|Time)?String\(|\buseFormatter\(\)|\bformat\.(?:dateTime|number|relativeTime)\(/;

const VALUE_RENDERER_OWNERS = new Set(["components/records/record-value.tsx"]);

function isRenderingSource({ file }: SourceFile) {
  if (file.startsWith("components/ui/")) return false;
  return file.startsWith("app/") || file.startsWith("components/") || file.endsWith(".tsx");
}

describe("rule 47: one value renderer per data type", () => {
  it("formats dates, numbers and money only inside the shared value renderers", () => {
    const sources = sourcesExcept(VALUE_RENDERER_OWNERS).filter(isRenderingSource);

    expectNoFindings(patternFindings(sources, VALUE_FORMAT));
  });
});

const PALETTE_COLOR =
  /\b(?:text|bg|border|ring|fill|stroke|from|to|via|outline|decoration|shadow|divide|accent|caret|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?(?:\/\d+)?\b/;
const LITERAL_COLOR =
  /(?<=^|[[(:,\s=])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch)\(/;

const COLOR_EXEMPTIONS: Allowlist = {
  "features/messaging/email-frame.tsx": "styles the sandboxed email document, which cannot read app tokens",
  "ee/messaging/email-settings.ts": "outgoing email HTML, rendered by mail clients without app tokens",
  "ee/messaging/email-styles.ts": "outgoing email HTML, rendered by mail clients without app tokens",
};

function isBrowserThemeColor(node: ts.Node) {
  for (let current = node.parent; current; current = current.parent)
    if (ts.isPropertyAssignment(current) && current.name.getText() === "themeColor") return true;
  return false;
}

function stringLiteralFindings(
  sources: SourceFile[],
  pattern: RegExp,
  applies: (node: ts.Node) => boolean = () => true,
) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!(ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node))) return;
      if (!applies(node)) return;
      const text = ts.isJsxText(node) ? node.getText(source.ast) : node.text;
      const match = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")).exec(text);
      if (match) findings.push(finding(source, node.getStart(source.ast), match[0]));
    });

  return findings;
}

const isStyledByAppTokens = (node: ts.Node) => !isBrowserThemeColor(node);

describe("rule 58: colors only through design tokens", () => {
  it("uses no Tailwind palette colors or literal color values outside the token owners", () => {
    const findings = [
      ...stringLiteralFindings(PAGE_SOURCES, PALETTE_COLOR, isStyledByAppTokens),
      ...stringLiteralFindings(PAGE_SOURCES, LITERAL_COLOR, isStyledByAppTokens),
    ];
    const isReviewed = ({ file }: Finding) => file in COLOR_EXEMPTIONS;

    const others = placesOf(findings.filter((found) => !isReviewed(found)));

    enforce(findings.filter(isReviewed), COLOR_EXEMPTIONS);
    expect(openPlacesOfPublicPages("fixed-colors", others)).toEqual([]);
  }, 30_000);

  it("exempts only the browser theme-color metadata, which cannot read CSS tokens", () => {
    const source = sourceFromText(
      "app/layout.tsx",
      'export const viewport = { themeColor: [{ color: "#eeeef0" }] };\nconst accent = { color: "#08080b" };',
    );
    expect(linesOf(stringLiteralFindings([source], LITERAL_COLOR, isStyledByAppTokens))).toEqual([2]);
  });
});

const ICON_LIBRARY = "lucide-react";
const FOREIGN_ICON_LIBRARY =
  /^(?:@tabler\/icons|react-icons|@heroicons|@radix-ui\/react-icons|@phosphor-icons|react-feather)/;

const INLINE_SVG_EXEMPTIONS: Allowlist = {
  "app/[locale]/(protected)/w/[workspace]/wiki/components/wiki-graph-canvas.tsx":
    "data graphic (the Knowledge Base map of pages and links), not an icon",
  "components/ai-connection/ai-client-logo.tsx": "third-party brand mark, not part of the icon set",
  "app/components/agent-chat/usage-ring.tsx": "data graphic (usage progress ring), not an icon",
  "app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-display-type-picker.tsx":
    "chart preview illustration",
};

describe("rule 58: icons from the shared icon set", () => {
  it(`imports icons only from ${ICON_LIBRARY}`, () => {
    expectNoFindings(importFindings(PAGE_SOURCES, FOREIGN_ICON_LIBRARY));
  });

  it("draws no inline svg icons on product surfaces", () => {
    enforce(patternFindings(PRODUCT_SOURCES, /<svg\b/), INLINE_SVG_EXEMPTIONS);
  });
});

const KEY_CAP_OWNERS = new Set(["components/keyboard/shortcut-keys.tsx", "components/keyboard/key-matching.ts"]);
const RAW_KEY_HINT = /<kbd\b|&#8984;|⌘|\\u2318/;

describe("rule 52: key hints only through the shared key caps", () => {
  it("renders keyboard hints only inside the shared key cap component", () => {
    expectNoFindings(patternFindings(sourcesExcept(KEY_CAP_OWNERS, PAGE_SOURCES), RAW_KEY_HINT));
  });
});

const TITLE_PROP_COMPONENTS = new Set([
  "AiConnectionSubstepHeader",
  "Alert",
  "AppModal",
  "AppModalHeading",
  "AutomationDrawerShell",
  "Avatar",
  "CardHeroHeader",
  "ChoiceCard",
  "ChooserCard",
  "ChooserHeading",
  "CodeBlockAccordion",
  "CollapsibleSection",
  "CommandDialog",
  "ConfigureGroup",
  "ConfirmDialog",
  "CreatePalette",
  "DetailHeader",
  "ErrorPageView",
  "LockedFeatureOverlay",
  "MenuRow",
  "ModelChangeSheet",
  "PageState",
  "PlanBanner",
  "PlanSidebarCard",
  "PlanUpsellNotice",
  "PlannerSidePanel",
  "ProviderRow",
  "RecordCardContent",
  "ResponsiveOverlay",
  "RowText",
  "ScopedRecordsSheet",
  "ScopedRecordsSheetFrame",
  "SectionHeader",
  "SettingRow",
  "SettingsPanel",
  "Step",
  "TimelineRow",
  "UnavailableCard",
  "UpsellCardHeader",
]);
const TITLE_EXEMPT_TAGS = new Set(["iframe", "title", "svg"]);
const TITLE_READERS = new Set([...TITLE_PROP_COMPONENTS, ...TITLE_EXEMPT_TAGS]);
/** Parts that hand every attribute on to the element they draw. */
const ATTRIBUTES_HANDED_ON = new Set(["AppLink", "Button", "IntlLink", "ThemedImage"]);

/** The public pages have many parts with a heading they call `title`, so there only these tags count. */
const drawsItsTitleAsHint = (tag: string) =>
  !TITLE_EXEMPT_TAGS.has(tag) && (/^[a-z]/.test(tag) || ATTRIBUTES_HANDED_ON.has(tag));

function nativeTitleFindings(sources: SourceFile[], isHint = (tag: string) => !TITLE_READERS.has(tag)) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = node.tagName.getText(source.ast);
      if (!isHint(tag)) return;
      const title = node.attributes.properties.find(
        (property) => ts.isJsxAttribute(property) && property.name.getText(source.ast) === "title",
      );
      if (title) findings.push(finding(source, title.getStart(source.ast), `<${tag} ${title.getText(source.ast)}`));
    });

  return findings;
}

const NATIVE_TITLE_EXEMPTIONS: Allowlist = {
  "components/shared/locale-menu.tsx": "public website and docs language menu, outside the product UI",
};

describe("rule 4: tooltips through the app Tooltip, never title attributes", () => {
  it("sets no native title attribute on product elements", () => {
    enforce(nativeTitleFindings(PRODUCT_SOURCES), NATIVE_TITLE_EXEMPTIONS);
  });

  it("sets no new native title attribute on a public page", () => {
    const findings = nativeTitleFindings(PAGE_SOURCES.filter(isPublicSource), drawsItsTitleAsHint);

    expect(openPlaces("native-titles", placesOf(findings))).toEqual([]);
  });

  it("recognizes a title that becomes a hint, and leaves the heading of a part alone", () => {
    const source = sourceFromText(
      "hero.tsx",
      [
        "const link = <AppLink href={home} title={name} />;",
        "const text = <p title={sentence}>{short}</p>;",
        "const video = <iframe title={name} />;",
        "const section = <FeatureSection title={heading} />;",
      ].join("\n"),
    );
    expect(linesOf(nativeTitleFindings([source], drawsItsTitleAsHint))).toEqual([1, 2]);
    expect(linesOf(nativeTitleFindings([source]))).toEqual([1, 2, 4]);
  });
});

function writtenProps(source: SourceFile, node: ts.JsxElement | ts.JsxSelfClosingElement) {
  return new Map(
    attributesOf(node)
      .properties.filter(ts.isJsxAttribute)
      .map((attribute) => [attribute.name.getText(source.ast), attribute.initializer?.getText(source.ast)]),
  );
}

const OPERATOR_AREA = "app/[locale]/(protected)/w/[workspace]/operator/";
const PHONE_ROW_PROPS = ["phoneRow", "renderCard"];

function listsWithoutPhoneRows(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if ((!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) || tagNameOf(node) !== "DataViewContent")
        return;
      const props = writtenProps(source, node);
      if (!PHONE_ROW_PROPS.some((name) => props.has(name)))
        findings.push(finding(source, node.getStart(source.ast), node.getText(source.ast)));
    });

  return findings;
}

function toolbarsWithoutPhoneRows(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    const rowsOfLists = new Set<string | undefined>();
    const toolbars: { node: ts.Node; phoneRow: string | undefined }[] = [];
    visit(source.ast, (node) => {
      if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const props = writtenProps(source, node);
      if (tagNameOf(node) === "DataViewContent" && props.has("phoneRow")) rowsOfLists.add(props.get("phoneRow"));
      if (tagNameOf(node) === "DataViewToolbar" && props.get("showDisplayOptions") !== "{false}")
        toolbars.push({ node, phoneRow: props.get("phoneRow") });
    });
    for (const { node, phoneRow } of toolbars)
      if (rowsOfLists.size > 0 && !rowsOfLists.has(phoneRow))
        findings.push(finding(source, node.getStart(source.ast), "DataViewToolbar without the phoneRow of its list"));
  }

  return findings;
}

describe("a list is made of rows on a phone, never of a table that is cut off", () => {
  it("says for every list of a workspace what its rows show", () => {
    expectNoFindings(listsWithoutPhoneRows(PRODUCT_SOURCES.filter(({ file }) => !file.startsWith(OPERATOR_AREA))));
  });

  it("tells the switches for fields the same, so that a phone offers only those that change something", () => {
    expectNoFindings(toolbarsWithoutPhoneRows(PRODUCT_SOURCES));
  });

  it("recognizes a list without rows and switches that do not know them", () => {
    const source = sourceFromText(
      "list.tsx",
      [
        "const table = <DataViewContent columns={columns} store={store} />;",
        "const list = <DataViewContent columns={columns} phoneRow={phoneRow} store={store} />;",
        "const bar = <DataViewToolbar store={store} />;",
        "const barOfTheList = <DataViewToolbar phoneRow={phoneRow} store={store} />;",
        "const barWithoutSwitches = <DataViewToolbar showDisplayOptions={false} store={store} />;",
      ].join("\n"),
    );
    expect(linesOf(listsWithoutPhoneRows([source]))).toEqual([1]);
    expect(linesOf(toolbarsWithoutPhoneRows([source]))).toEqual([3]);
  });
});

const COLUMN_HOOK = /^use[A-Z]\w*Columns$/;

function columnsGivenNewFunctions(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if (!ts.isCallExpression(node) || !COLUMN_HOOK.test(node.expression.getText(source.ast))) return;
      for (const argument of node.arguments)
        visit(argument, (part) => {
          if (ts.isArrowFunction(part) || ts.isFunctionExpression(part))
            findings.push(finding(source, part.getStart(source.ast), part.getText(source.ast)));
        });
    });

  return findings;
}

describe("a cell of a list stays the same component while the list is open", () => {
  it("hands a column hook no function that is new on every render", () => {
    expectNoFindings(columnsGivenNewFunctions(PRODUCT_SOURCES));
  });

  it("recognizes a function written into the call", () => {
    const source = sourceFromText(
      "list.tsx",
      [
        "const fresh = useRuleColumns({ model, onToggle: (item) => toggle(item) });",
        "const stable = useRuleColumns({ model, store, canToggle });",
        "const rows = useRuleRows(() => []);",
      ].join("\n"),
    );
    expect(linesOf(columnsGivenNewFunctions([source]))).toEqual([1]);
  });
});

// `isBusy` and `isLoading` of a store lock a whole form, and the press that sends it is not the switch.
const OWN_SAVING = /pending|saving|\bbusy\b/i;

function switchesDisabledByTheirSaving(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if ((!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) || tagNameOf(node) !== "Switch") return;
      const disabled = writtenProps(source, node).get("disabled");
      if (disabled && OWN_SAVING.test(disabled))
        findings.push(finding(source, node.getStart(source.ast), `Switch disabled=${disabled}`));
    });

  return findings;
}

describe("a switch keeps the focus while it saves", () => {
  it("is not disabled by its own saving", () => {
    expectNoFindings(switchesDisabledByTheirSaving(PRODUCT_SOURCES));
  });

  it("recognizes a switch that is", () => {
    const source = sourceFromText(
      "row.tsx",
      [
        "const lost = <Switch checked={on} disabled={!allowed || store.pending.has(id)} />;",
        "const lostInRow = <Switch checked={on} disabled={!allowed || pendingId === item.id} />;",
        "const lostInCard = <Switch checked={on} disabled={isSaving} />;",
        "const kept = <Switch checked={on} disabled={!allowed} pending={store.pending.has(id)} />;",
        "const inForm = <Switch checked={on} disabled={store.isLoading || store.isBusy} />;",
        "const button = <Button disabled={saving} />;",
      ].join("\n"),
    );
    expect(linesOf(switchesDisabledByTheirSaving([source]))).toEqual([1, 2, 3]);
  });
});

const EMPTY_PAGE_PROPS = ["icon", "description", "background"];

function bareEmptyPages(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources)
    visit(source.ast, (node) => {
      if ((!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) || tagNameOf(node) !== "PageState") return;
      const values = writtenProps(source, node);
      const missing = EMPTY_PAGE_PROPS.filter((name) => !values.has(name));
      if (values.get("state") === '"empty"' && missing.length > 0)
        findings.push(finding(source, node.getStart(source.ast), `empty PageState without ${missing.join(", ")}`));
    });

  return findings;
}

describe("an empty page says what belongs there", () => {
  it("shows an icon, a sentence and the shape of the page behind", () => {
    expectNoFindings(bareEmptyPages(PRODUCT_SOURCES.filter(({ file }) => file.endsWith("-page-view.tsx"))));
  });

  it("recognizes an empty page that shows a title alone", () => {
    const source = sourceFromText(
      "calendar-page-view.tsx",
      [
        'const bare = <PageState state="empty" title={title} />;',
        'const whole = <PageState background={shape} description={text} icon={Icon} state="empty" title={title} />;',
        'const failed = <PageState state="error" title={title} />;',
      ].join("\n"),
    );
    expect(formatFindings(bareEmptyPages([source]))).toEqual([
      "calendar-page-view.tsx:1: empty PageState without icon, description, background",
    ]);
  });
});

const ONE_NAME = /^\{\w+\}$/;

function pagesWithTwoWordsForNew(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    const names = new Set<string>();
    const emptyPages: ts.Node[] = [];
    visit(source.ast, (node) => {
      if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const props = writtenProps(source, node);
      if (tagNameOf(node) === "DataViewEmpty" && props.get("reason") !== '"filtered"') emptyPages.push(node);
      if (tagNameOf(node) !== "DataViewToolbar" || !props.has("onAdd")) return;
      const name = props.get("addLabel") ?? "no word";
      if (ONE_NAME.test(name)) names.add(name);
      else findings.push(finding(source, node.getStart(source.ast), `button at the top: ${name}`));
    });
    for (const name of names)
      for (const node of emptyPages)
        if (!node.getText(source.ast).includes(name))
          findings.push(finding(source, node.getStart(source.ast), `empty page without ${name}`));
  }

  return findings;
}

describe("a page has one word for the thing that starts there", () => {
  it("names the button at the top and the button of the empty page once, for both", () => {
    expectNoFindings(pagesWithTwoWordsForNew(PRODUCT_SOURCES));
  });

  it("recognizes a second word on the empty page and a name that is written only at the top", () => {
    const twoWords = sourceFromText(
      "roles-page-view.tsx",
      [
        "const bar = <DataViewToolbar addLabel={newLabel} onAdd={add} store={store} />;",
        "const same = <DataViewEmpty action={<Button>{newLabel}</Button>} store={store} />;",
        'const other = <DataViewEmpty action={<Button>{t("Common.actions.add")}</Button>} store={store} />;',
        'const filtered = <DataViewEmpty reason="filtered" store={store} />;',
      ].join("\n"),
    );
    const onlyAtTheTop = sourceFromText(
      "webhooks-page-view.tsx",
      'const bar = <DataViewToolbar addLabel={t("Webhooks.new")} onAdd={add} store={store} />;',
    );
    expect(formatFindings(pagesWithTwoWordsForNew([twoWords, onlyAtTheTop]))).toEqual([
      "roles-page-view.tsx:3: empty page without {newLabel}",
      'webhooks-page-view.tsx:1: button at the top: {t("Webhooks.new")}',
    ]);
  });
});

const ROW_CONTAINER_TAGS = new Set(["CollapsibleSection", "AppCardBody"]);
const INSET_ROW_DIVIDER = /(?:^|\s)(?:divide-y|border-y)(?:\s|$)/;
const OWN_FRAME = /(?=.*(?:^|\s)rounded-\w+(?:\s|$))(?=.*(?:^|\s)border(?:\s|$))/;

function stringConstants(source: SourceFile) {
  const constants = new Map<string, ts.Node>();
  visit(source.ast, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      constants.set(node.name.text, node.initializer);
  });
  return constants;
}

function insetRowDividerFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];

  for (const source of sources) {
    const constants = stringConstants(source);
    visit(source.ast, (container) => {
      const tag = tagNameOf(container);
      if (!tag || !ROW_CONTAINER_TAGS.has(tag)) return;
      visit(container, (node) => {
        if (!ts.isJsxAttribute(node) || node.name.getText(source.ast) !== "className") return;
        const expression =
          node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression : undefined;
        const resolved = expression && ts.isIdentifier(expression) ? constants.get(expression.text) : undefined;
        visit(resolved ?? node, (literal) => {
          if (
            (ts.isStringLiteral(literal) || ts.isNoSubstitutionTemplateLiteral(literal)) &&
            INSET_ROW_DIVIDER.test(literal.text) &&
            !OWN_FRAME.test(literal.text)
          )
            findings.push(finding(source, node.getStart(source.ast), `<${tag}> rows: ${literal.text}`));
        });
      });
    });
  }

  return findings;
}

describe("rule 68: rows inside cards and sections through SectionRows", () => {
  it("draws no inset row dividers inside a card body or collapsible section", () => {
    expectNoFindings(insetRowDividerFindings(PRODUCT_SOURCES));
  });
});

const WIDE_FIELDSET = /<fieldset\b(?![^>]*\bmin-w-0\b)[^>]*>/;

describe("a group of fields is never wider than the room it has", () => {
  it("lets every fieldset shrink, which a browser does not do by itself", () => {
    expectNoFindings(patternFindings(PAGE_SOURCES, WIDE_FIELDSET));
  });

  it("recognizes a fieldset that keeps the width of its longest line", () => {
    const source = sourceFromText(
      "times.tsx",
      [
        'const wide = <fieldset className="flex flex-col gap-2">{times}</fieldset>;',
        'const shrinking = <fieldset className="flex min-w-0 flex-col gap-2">{times}</fieldset>;',
      ].join("\n"),
    );
    expect(linesOf(patternFindings([source], WIDE_FIELDSET))).toEqual([1]);
  });
});

const SENTENCE_COMPONENT = /^[A-Z]\w*Sentence\w*$/;
const SENTENCE_ATTRIBUTE = /^data-[\w-]*sentence[\w-]*$/;
const CHIP_TAGS = new Set(["AppChip", "ClickableChip", "MemberChip"]);

function sentenceScopes(source: SourceFile) {
  const scopes: ts.Node[] = [];
  visit(source.ast, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && SENTENCE_COMPONENT.test(node.name.text)) scopes.push(node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && SENTENCE_COMPONENT.test(node.name.text))
      scopes.push(node);
    if (
      (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
      attributesOf(node).properties.some(
        (property) => ts.isJsxAttribute(property) && SENTENCE_ATTRIBUTE.test(property.name.getText(source.ast)),
      )
    )
      scopes.push(node);
  });
  return scopes;
}

function sentenceChipFindings(sources: SourceFile[]) {
  const findings: Finding[] = [];
  let scopeCount = 0;

  for (const source of sources)
    for (const scope of sentenceScopes(source)) {
      scopeCount += 1;
      visit(scope, (node) => {
        if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return;
        const tag = tagNameOf(node);
        if (tag && CHIP_TAGS.has(tag))
          findings.push(finding(source, node.getStart(source.ast), `<${tag}> inside a sentence, use <InlineChip>`));
      });
    }

  return { findings, scopeCount };
}

describe("rule 66: chips inside sentences use the inline chip", () => {
  it("renders every chip inside a sentence component as the shared InlineChip", () => {
    const { findings, scopeCount } = sentenceChipFindings(PRODUCT_SOURCES);

    expect(scopeCount).toBeGreaterThan(0);
    expectNoFindings(findings);
  });
});

describe("exception membership against the review base", () => {
  it(
    "adds no exception members beyond the review base and the reviewed additions",
    () => {
      expect(unreviewedExceptionAdditions("design-system.test.ts")).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );
});
