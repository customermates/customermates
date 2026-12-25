import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { clientGraph, reachedBy, routeSources } from "./client-graph";
import { parseSource, readSourceText, REPO_ROOT, REPO_SCAN_TIMEOUT_MS } from "./walk";

// The sign-in page, the sign-up page and the page for the code show one form each, and the first two are often the first
// page of a visit, so they share a small store. The store of the signed-in app would bring every dialog, list and chart
// store with it, and shared code is typed against that store: a read of something only the big one has compiles and
// fails in the browser.
const ENTRY_STORE = join("app", "stores", "entry.store.ts");
const SHARED_STORE = join("app", "stores", "signed-out.store.ts");

const FORBIDDEN = [
  { id: join("app", "stores", "root.store.ts"), reason: "it imports every store of the signed-in app" },
  { id: "generated/prisma", reason: "import the enum as a type and use its string literals" },
  { id: "zod", reason: "schemas validate on the server" },
];

// Asked only by a form that belongs to a resource with permissions; a signed-out form has none.
const NOT_READ_WHEN_SIGNED_OUT = [`${join("core", "base", "base-form.store.ts")}: userStore`];

// What `prefetchOnIntent` may say on a link that waits: itself, or what a form knows about its page.
const WAITING = [undefined, "{true}", "{linksWait}"];

const entries = [...routeSources("app", { deep: false }), ...routeSources("app/[locale]/(entry)")];
const graph = clientGraph(entries);

function sourceOf(file: string): ts.SourceFile {
  return parseSource(file, readSourceText(join(REPO_ROOT, file)));
}

function probe(text: string): ts.SourceFile {
  return ts.createSourceFile("probe.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

// What a file reads from the store that `useRootStore` is typed as: through the hook, a field or parameter with that
// store, or a name given to any of them.
function rootStoreReads(source: ts.SourceFile): string[] {
  const reads: string[] = [];
  const aliases = new Set(["rootStore"]);
  const isRootStore = (node: ts.Expression | undefined): boolean => {
    if (!node) return false;
    if (ts.isIdentifier(node)) return aliases.has(node.text);
    if (ts.isPropertyAccessExpression(node)) return node.name.text === "rootStore";
    if (ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)) return isRootStore(node.expression);
    return ts.isCallExpression(node) && node.expression.getText(source) === "useRootStore";
  };
  const bind = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) aliases.add(name.text);
    if (ts.isObjectBindingPattern(name))
      reads.push(...name.elements.map((element) => (element.propertyName ?? element.name).getText(source)));
  };
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && isRootStore(node.initializer)) bind(node.name);
    if (ts.isParameter(node) && node.type?.getText(source) === "RootStore") bind(node.name);
    if (ts.isPropertyAccessExpression(node) && isRootStore(node.expression)) reads.push(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return reads;
}

function membersOfEntryStore(): Set<string> {
  const members = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isClassElement(node) && node.name) members.add(node.name.getText());
    if (ts.isParameterPropertyDeclaration(node, node.parent)) members.add(node.name.getText());
    ts.forEachChild(node, visit);
  };
  for (const file of [SHARED_STORE, ENTRY_STORE]) visit(sourceOf(file));
  return members;
}

function fetchesInView(element: ts.JsxOpeningLikeElement, source: ts.SourceFile): boolean {
  const attributes = new Map(
    element.attributes.properties
      .filter(ts.isJsxAttribute)
      .map((attribute) => [attribute.name.getText(source), attribute.initializer?.getText(source)]),
  );
  const waits = attributes.has("prefetchOnIntent") && WAITING.includes(attributes.get("prefetchOnIntent"));
  return element.tagName.getText(source) !== "a" && !waits && attributes.get("prefetch") !== "{false}";
}

// The pages for a login outside this group that a link names in its `href`, itself or through the variables of its
// file, and that Next fetches as soon as the link is in view. An address in an object is reported too, because nothing
// says there which link will use it.
function authPagesFetchedInView(source: ts.SourceFile): string[] {
  const values = new Map<string, ts.Expression[]>();
  const addresses: ts.Node[] = [];
  const collect = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      values.set(node.name.text, [...(values.get(node.name.text) ?? []), node.initializer]);
    if ((ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && node.name.getText(source) === "href") {
      if (node.initializer && (ts.isPropertyAssignment(node) || fetchesInView(node.parent.parent, source)))
        addresses.push(node.initializer);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);

  const found = new Set<string>();
  const followed = new Set<string>();
  const read = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) && /^\/auth\/(?!(?:signin|signup|verify-email)\b)/u.test(node.text))
      found.add(node.text);
    if (ts.isIdentifier(node) && !followed.has(node.text)) {
      followed.add(node.text);
      values.get(node.text)?.forEach(read);
    }
    ts.forEachChild(node, read);
  };
  addresses.forEach(read);
  return [...found];
}

describe("client graph of the sign-in page, the sign-up page and the page for the code", () => {
  it("walks the three pages and their store", () => {
    expect(graph.files).toContain(ENTRY_STORE);
    expect(graph.files).toContain(join("app", "[locale]", "(entry)", "auth", "signin", "sign-in-form.tsx"));
    expect(graph.files).toContain(join("app", "[locale]", "(entry)", "auth", "signup", "sign-up-form.tsx"));
    expect(graph.files).toContain(join("app", "[locale]", "(entry)", "auth", "verify-email", "verify-email-card.tsx"));
  });

  it.each(FORBIDDEN)("keeps $id out of the browser bundle", ({ id, reason }) => {
    const chain = reachedBy(graph, id);

    expect(chain, chain === null ? "" : `${id} reaches the browser via:\n  ${chain.join("\n  -> ")}\n${reason}`).toBe(
      null,
    );
  });

  it.each([
    ["the hook", "useRootStore().userStore;"],
    ["the hook, taken apart", "const { userStore } = useRootStore();"],
    ["a variable", "const root = useRootStore(); root.userStore;"],
    ["a variable, taken apart later", "const root = useRootStore(); const { userStore: user } = root;"],
    ["a field", "class Probe { read() { return this.rootStore.userStore; } }"],
    ["a field of another store", "form.rootStore.userStore;"],
    ["a parameter", "function read(store: RootStore) { return store.userStore; }"],
  ])("sees what a file reads through %s", (_, text) => {
    expect(rootStoreReads(probe(text))).toEqual(["userStore"]);
  });

  it(
    "has every store that its files read, those loaded later included",
    () => {
      const members = membersOfEntryStore();
      const missing = [...clientGraph(entries, { followLazy: true }).files].flatMap((file) =>
        rootStoreReads(sourceOf(file))
          .filter((name) => !members.has(name))
          .map((name) => `${file}: ${name}`),
      );

      expect([...members]).toContain("signInStore");
      expect([...new Set(missing)], "add the store to EntryStore, or do not read it on these pages").toEqual(
        NOT_READ_WHEN_SIGNED_OUT,
      );
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  // Next fetches the scripts of every link in view. The other pages for a login mount the big store, so one such
  // link brings all that the small store leaves out while the form itself is still loading.
  it("fetches the other pages for a login when somebody reaches for their link or the page has come to rest", () => {
    const fetched = [...graph.files].flatMap((file) =>
      authPagesFetchedInView(sourceOf(file)).map((page) => `${file}: ${page}`),
    );

    expect(fetched, "add prefetchOnIntent to the link, or {linksWait} to it as in sign-in-form.tsx").toEqual([]);
  });

  it.each([
    ['<AppLink href="/auth/reset" />', true],
    ['<AppLink prefetch={true} href="/auth/reset" />', true],
    ['<AppLink href={intent ? withIntent("/auth/reset", intent) : "/auth/reset"} />', true],
    ['const cta = { href: "/auth/reset" };', true],
    ['const path = withCampaign("/auth/reset"); <AppLink href={path} />;', true],
    ['const page = "/auth/reset"; const path = withCampaign(page); <AppLink href={path} />;', true],
    ['<AppLink href="/auth/reset" prefetchOnIntent={false} />', true],
    ['<AppLink href="/auth/reset" prefetchOnIntent={pageRests} />', true],
    ['<AppLink prefetchOnIntent href="/auth/reset" />', false],
    ['<AppLink href="/auth/reset" prefetchOnIntent={true} />', false],
    ['<AppLink href="/auth/reset" prefetchOnIntent={linksWait} />', false],
    ['const path = withCampaign("/auth/reset"); <AppLink prefetchOnIntent href={path} />;', false],
    ['<AppLink href="/auth/reset" prefetch={false} />', false],
    ['<a href="/auth/reset" />', false],
    ['<AppLink href="/auth/signin" />', false],
    ['<AppLink href="/auth/signup" />', false],
    ['<AppLink href="/auth/verify-email" />', false],
    ['pathname !== "/auth/reset";', false],
  ])("judges %s", (text, fetched) => {
    expect(authPagesFetchedInView(probe(text))).toEqual(fetched ? ["/auth/reset"] : []);
  });
});
