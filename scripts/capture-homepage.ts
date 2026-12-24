import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import ExcelJS from "exceljs";

import {
  newCaptureContext,
  openReadyPage,
  sha256,
  withRetries,
  workspaceTimeZone,
  type CaptureViewport,
} from "./lib/capture-page";
import { captureRevision } from "./lib/capture-revision";
import { isLoopbackBaseUrl, workerCount } from "./lib/capture-solutions-options";

import { DEMO_DEFAULT_RECORD_TYPE_IDS } from "@/components/marketing/product-demo-src";
import { findSolution, solutionDataLocaleForUiLocale } from "@/core/solutions/solution-catalog";
import { mapInParallel } from "@/core/utils/map-in-parallel";
import { ASSET_LOCALES, type AssetLocale } from "@/i18n/locale-registry";
import { solutionContent } from "@/prisma/seeds/solutions/define-solution";
import { SOLUTION_DEFINITIONS } from "@/prisma/seeds/solutions/definitions";

// Homepage product stills from the seeded local demo instance (APP_MODE=demo, prisma db seed), in both themes and
// every content locale. Section stills are clipped to the bounding box of real UI elements (a panel, whole message
// rows, whole board columns, table columns) plus an even gutter, so no crop runs through text, a card or a column.
// Scenarios pick seeded items by position, which is the same in every locale of the small-business story.
// Usage: tsx scripts/capture-homepage.ts [--base-url http://127.0.0.1:3000] [--only name,name] [--locales es,pt]
//   [--workers 4] [--revision <commit of an exported copy>] [--allow-dirty]
// Writes public/captures/<theme>/<name>-<locale>.png. A run over all stills also writes their sizes
// (homepage-captures.json) and the run with every sha256 (homepage-capture-run.json) next to the homepage components;
// a run over some of them is for trying out a scene.

type Theme = "dark" | "light";

const COMPONENT_ROOT = join(process.cwd(), "app", "[locale]", "(static)", "components");

const SOLUTION = findSolution("smb");
const LINKEDIN = findSolution("linkedin-crm");
const AGENCIES = findSolution("agencies");
const CONSULTANTS = findSolution("consultants");
// the authored conversations of the small-business and agencies stories; the inbox list orders them by the hour the seed ran
const THREAD = { draft: 0, linkedin: 2, whatsapp: 3 } as const;
const AGENCY_HANDOVER_THREAD = 5;
const AGENDA_DAYS = 5;
const CONTACT_ROWS = 8;
const IMPORT_CONTACTS = [
  { company: "Brightwater", first: "Priya", last: "Nair" },
  { company: "Harborline", first: "Tom", last: "Becker" },
  { company: "Kestrel Studio", first: "Lena", last: "Okafor" },
  { company: "Webb & Co", first: "Marcus", last: "Webb" },
] as const;
const CONTACT_COLUMN = { company: 7, firstName: 2, jobTitle: 5, lastName: 3 } as const;
const IMPORT_EMAIL_HEADER = "E-Mail";
// contact list position of the partner at the law firm (James Finch, Jakob Fink in German)
const PARTNER_ROW = 6;
const GUTTER = 12;

// The words the scenarios look for in the interface, in every asset locale's spelling (message catalogs and seeded stories).
const LABELS = {
  addFromFile: [
    "aus datei hinzufügen",
    "add from file",
    "añadir desde archivo",
    "toevoegen uit bestand",
    "dodaj z pliku",
    "adicionar de um arquivo",
  ],
  contactDetails: [
    "kontaktdaten",
    "contact details",
    "datos de contacto",
    "contactgegevens",
    "dane kontaktowe",
    "dados de contato",
  ],
  dayRates: ["tagessätze", "day rates", "tarifas diarias", "dagtarieven", "stawki dzienne", "diárias"],
  decisionRole: [
    "rolle in der entscheidung",
    "decision role",
    "papel en la decisión",
    "rol in de beslissing",
    "rola w decyzji",
    "papel na decisão",
  ],
  firstName: ["vorname", "first name", "nombre", "voornaam", "imię", "nome"],
  jobTitle: ["position", "job title", "cargo", "functie", "stanowisko", "cargo"],
  lastName: ["nachname", "last name", "apellidos", "achternaam", "nazwisko", "sobrenome"],
  lastRun: [
    "letzter lauf",
    "last run",
    "última ejecución",
    "laatste uitvoering",
    "ostatnie uruchomienie",
    "última execução",
  ],
  next: ["weiter", "next", "siguiente", "volgende", "dalej", "próximo"],
  sendDraft: [
    "entwurf senden",
    "send draft",
    "enviar el borrador",
    "concept versturen",
    "wyślij szkic",
    "enviar rascunho",
  ],
} satisfies Record<string, string[]>;

// any locale's spelling of one label; the scenarios run in a known locale, but the route alone keeps them locale-free
const label = (name: keyof typeof LABELS, { exact = false }: { exact?: boolean } = {}): RegExp => {
  const alternatives = LABELS[name].join("|");
  return new RegExp(exact ? `^\\s*(${alternatives})\\s*$` : alternatives, "iu");
};

const DESKTOP: CaptureViewport = { deviceScaleFactor: 2, height: 900, width: 1440 };
const DESKTOP_WIDE: CaptureViewport = { deviceScaleFactor: 2, height: 900, width: 1600 };
const NARROW: CaptureViewport = { deviceScaleFactor: 2.5, height: 1000, width: 1024 };
const PHONE: CaptureViewport = { deviceScaleFactor: 2, height: 844, width: 390 };
// a window just tall enough for the last messages of a thread and its composer, with no gap between them
const THREAD_ENDING: CaptureViewport = { deviceScaleFactor: 2, height: 760, width: 1440 };
// a dialog as wide as a use-case card shows it, so its two columns of choices keep whole labels
const NARROW_DIALOG_WIDTH = 520;
const DESKTOP_DIALOG_WIDTH = 800;
const THREAD_PANEL: CaptureViewport = { deviceScaleFactor: 2, height: 900, width: 1100 };

type Shot = {
  clip?: (page: Page) => Promise<Locator[]>;
  name: string;
  prepare?: (page: Page, locale: AssetLocale) => Promise<void>;
  route: (locale: AssetLocale) => string;
  viewport: CaptureViewport;
  // space added around the clip elements; 0 when they carry their own padding
  gutter?: number;
  // the clip never reaches past this element, so a gutter stops at the edge of the surface it belongs to
  within?: (page: Page) => Locator;
  // the solution whose workspace the route opens, for its time zone; the small-business story when absent
  solution?: typeof SOLUTION;
  // the clip keeps only this many CSS px from its left edge, for a still that a card shows running off to the right
  clipWidth?: number | ((page: Page) => Promise<number>);
};

type Look = { locale: AssetLocale; shot: Shot; theme: Theme };
type Captured = { height: number; sha256: string; width: number };

const lookKey = (theme: Theme, name: string, locale: AssetLocale) => `${theme}/${name}-${locale}`;

const route = (path: string) => (locale: AssetLocale) => `/${locale}/w/${SOLUTION.workspaceSlugs[locale]}/${path}`;
const linkedinRoute = (path: string) => (locale: AssetLocale) =>
  `/${locale}/w/${LINKEDIN.workspaceSlugs[locale]}/${path}`;
const inSolution = (solution: typeof SOLUTION) => (path: string) => (locale: AssetLocale) =>
  `/${locale}/w/${solution.workspaceSlugs[locale]}/${path}`;
const records = (list: "contacts" | "deals") => (locale: AssetLocale) =>
  route(`records/${DEMO_DEFAULT_RECORD_TYPE_IDS[locale][list]}`)(locale);

async function closeAgentPanel(page: Page): Promise<void> {
  const close = page.locator("#agent-panel-dialog button[aria-label*='lose']").first();
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
  await closeAgentPanel(page);
}

// the header and cards of the first whole board columns
async function boardColumns(page: Page, count: number): Promise<Locator[]> {
  const columns = page.locator("main [data-group-key]");
  const nodes: Locator[] = [];
  for (let index = 0; index < Math.min(await columns.count(), count); index++) {
    const column = columns.nth(index);
    nodes.push(column.locator("[data-item-actions]").first());
    const cards = column.locator('[aria-roledescription="draggable"]');
    for (let card = 0; card < (await cards.count()); card++) nodes.push(cards.nth(card));
  }
  return nodes;
}

// the one accent of the still: the saved reply draft is the agent's work, so it carries a ring in the agent token
async function markDraft(page: Page): Promise<void> {
  await page
    .locator("main [data-email-header]")
    .last()
    .evaluate((header) => {
      let card: HTMLElement | null = header as HTMLElement;
      while (card && getComputedStyle(card).borderTopLeftRadius === "0px") card = card.parentElement;
      if (!card) throw new Error("the reply draft has no card");
      card.style.boxShadow = "0 0 0 2px var(--foreground)";
    });
}

// the title the inbox list shows for an authored conversation: its subject, its name, or the contact it is with
function threadLabel(solution: typeof SOLUTION, locale: AssetLocale, index: number): string {
  const content = solutionContent(SOLUTION_DEFINITIONS[solution.id], solutionDataLocaleForUiLocale(locale));
  const thread = content.messaging!.threads[index];
  const contact = content.records.contact.find((record) => record.key === thread.with[0])!;
  return thread.subject ?? thread.name ?? `${contact.values.firstName} ${contact.values.lastName}`;
}

async function openThread(page: Page, solution: typeof SOLUTION, locale: AssetLocale, index: number): Promise<void> {
  const label = threadLabel(solution, locale, index);
  await page.locator("#inbox-thread-list button[data-thread-id]").filter({ hasText: label }).first().click();
  await page.waitForURL(/threadId=/u, { timeout: 20_000 });
  await settle(page);
}

// the first thread of the list that ends in a saved reply draft; the LinkedIn sales story has one, in a LinkedIn conversation
async function openThreadWithDraft(page: Page): Promise<void> {
  const threads = page.locator("#inbox-thread-list button[data-thread-id]");
  const draft = page.locator("main button").filter({ hasText: label("sendDraft") });
  for (let position = 0; position < (await threads.count()); position++) {
    await threads.nth(position).click();
    await page.waitForURL(/threadId=/u, { timeout: 20_000 });
    await settle(page);
    if ((await draft.count()) > 0) return;
  }
  throw new Error(`${page.url()}: no thread ends in a reply draft`);
}

async function isolateDialog(page: Page, width = NARROW_DIALOG_WIDTH): Promise<void> {
  await page.locator('[data-slot="dialog-content"]').waitFor({ state: "visible", timeout: 20_000 });
  await page.setViewportSize({ height: page.viewportSize()!.height, width });
  await page.waitForTimeout(800);
  await page.addStyleTag({
    content:
      '[data-slot="dialog-overlay"] { background: transparent !important; backdrop-filter: none !important; } body > :not([data-slot="dialog-content"]) { visibility: hidden !important; }',
  });
  await page.evaluate(() => document.querySelector("main")?.replaceChildren());
  await page.waitForTimeout(300);
}

// the key creation dialog on its own: the scrim, the page behind it and the loading placeholders of an empty list stay out of the still
async function openKeyDialogAlone(page: Page): Promise<void> {
  await page.locator("#settings-api-keys-generate").click();
  await isolateDialog(page);
}

async function openSearchAlone(page: Page): Promise<void> {
  const partner = await page.locator("main table tbody tr").nth(PARTNER_ROW).locator("td").nth(1).innerText();
  await page.keyboard.press("Control+k");
  await page.locator('[data-slot="dialog-content"]').waitFor({ state: "visible", timeout: 20_000 });
  await page.keyboard.type(partner.trim().split(/\s+/u).at(-1)!, { delay: 60 });
  await page.locator("[cmdk-item]").nth(3).waitFor({ state: "visible", timeout: 20_000 });
  await page.waitForTimeout(800);
  await isolateDialog(page, DESKTOP_DIALOG_WIDTH);
}

async function writeImportWorkbook(page: Page): Promise<string> {
  const labels = (await page.locator("main table thead th").allTextContents()).map((text) => text.trim());
  const jobTitles = await page
    .locator(`main table tbody tr td:nth-child(${CONTACT_COLUMN.jobTitle + 1})`)
    .allInnerTexts();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sheet1");
  sheet.addRow([
    labels[CONTACT_COLUMN.firstName],
    labels[CONTACT_COLUMN.lastName],
    labels[CONTACT_COLUMN.company],
    IMPORT_EMAIL_HEADER,
    labels[CONTACT_COLUMN.jobTitle],
  ]);
  IMPORT_CONTACTS.forEach(({ company, first, last }, index) =>
    sheet.addRow([
      first,
      last,
      company,
      `${first}.${last}@${company.toLowerCase().replace(/[^a-z]+/gu, "")}.example`.toLowerCase(),
      jobTitles[index].trim(),
    ]),
  );
  const file = join(mkdtempSync(join(tmpdir(), "capture-import-")), "contacts-2026.xlsx");
  await workbook.xlsx.writeFile(file);
  return file;
}

async function openImportMappingAlone(page: Page): Promise<void> {
  const file = await writeImportWorkbook(page);
  await page.locator("#records-more").click();
  await page.getByText(label("addFromFile")).first().click();
  await page.locator('[data-slot="dialog-content"] input[type="file"]').setInputFiles(file);
  const next = page.locator('[data-slot="dialog-content"] button').filter({ hasText: label("next", { exact: true }) });
  await next.click();
  await page
    .locator('[data-slot="dialog-content"] [role="combobox"]')
    .first()
    .waitFor({ state: "visible", timeout: 20_000 });
  await isolateDialog(page, DESKTOP_DIALOG_WIDTH);
}

async function openAgenda(page: Page): Promise<void> {
  // the view switch, not the first "Agenda": in Dutch the calendar page itself is titled "Agenda" too
  await page
    .locator('[data-slot="segmented-control-item"]')
    .filter({ hasText: /^\s*agenda\s*$/iu })
    .first()
    .click();
  await page.locator("main ol > li").first().waitFor({ state: "visible", timeout: 20_000 });
  await page.locator("main .animate-spin").waitFor({ state: "detached", timeout: 20_000 });
  await page.waitForTimeout(800);
}

async function showContactColumns(page: Page): Promise<void> {
  await page.locator("#records-display-options").click();
  for (const name of ["firstName", "lastName", "contactDetails", "jobTitle", "decisionRole"] as const)
    await page.getByRole("checkbox", { name: label(name, { exact: true }) }).setChecked(false);
  await page.keyboard.press("Escape");
  await page.mouse.click(1000, 880);
  await page.waitForTimeout(800);
}

async function openKnowledgePage(page: Page): Promise<void> {
  const dayRates = label("dayRates");
  await page.locator("#wiki-pages-panel").getByText(dayRates).first().click();
  await page.waitForFunction(
    (source) =>
      new RegExp(source, "iu").test(document.querySelector<HTMLTextAreaElement>("textarea#title")?.value ?? ""),
    dayRates.source,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(800);
}

// the width a clip needs to keep the whole wiki page title (a Spanish title is wider than the usual 560 px) with the gutter
// of that clip on both sides
async function wikiTitleClipWidth(page: Page, gutter: number): Promise<number> {
  const textWidth = await page.locator("textarea#title").evaluate((node) => {
    const style = getComputedStyle(node);
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return context.measureText((node as HTMLTextAreaElement).value).width + Number.parseFloat(style.paddingLeft);
  });
  return Math.ceil(textWidth) + 2 * gutter;
}

async function openRow(page: Page, position: number): Promise<void> {
  // the row link opens a drawer; the still shows the full record page that the same link points at. Phones list
  // records as cards, so the link is read from the table at desktop width.
  const phone = page.viewportSize()!;
  if (phone.width < DESKTOP.width) await page.setViewportSize({ height: DESKTOP.height, width: DESKTOP.width });
  const href = await page.locator("main tbody tr").nth(position).locator("a[href]").first().getAttribute("href");
  await page.setViewportSize(phone);
  if (!href) throw new Error(`${page.url()}: row ${position} has no record link`);
  const workspace = page.url().replace(/\/records\/.*$/u, "");
  await page.goto(`${workspace}${href}`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await settle(page);
}

async function openPipelineView(page: Page): Promise<void> {
  await page
    .locator("main")
    .getByText(/^pipeline$/iu)
    .first()
    .click();
  await page.waitForURL(/viewMode=card/u, { timeout: 20_000 });
  await settle(page);
}

// the data model graph zoomed to the deals list and its line items (their sub-list group), as on the homepage stage;
// the wheel pans this graph, so it centres the group with the wheel and zooms with the graph's own zoom-in control
const zoomToDealGraph = (locale: AssetLocale) => async (page: Page) => {
  const group = page.locator(`.react-flow__node[data-id="sublists:${DEMO_DEFAULT_RECORD_TYPE_IDS[locale].deals}"]`);
  const pane = await page.locator(".react-flow").first().boundingBox();
  if (!pane) throw new Error(`${page.url()}: the graph is not visible`);
  // the graph controls sit bottom left, zoom in on top; their labels are translated, so the button is found by position
  await page.evaluate(() => {
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>('main button[data-size="icon-sm"][data-variant="secondary"]'),
    )
      .filter(
        (button) =>
          button.getBoundingClientRect().left < 480 && button.getBoundingClientRect().top > window.innerHeight / 2,
      )
      .sort((left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top);
    controls[0]?.setAttribute("data-capture-zoom-in", "");
  });
  const zoomIn = page.locator("[data-capture-zoom-in]");
  const centre = async () => {
    for (let pass = 0; pass < 4; pass++) {
      const box = await group.boundingBox();
      if (!box) throw new Error(`${page.url()}: the deals group is not visible`);
      const dx = box.x + box.width / 2 - (pane.x + pane.width / 2);
      const dy = box.y + box.height / 2 - (pane.y + pane.height / 2);
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return box;
      await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
      await page.mouse.wheel(dx, dy);
      await page.waitForTimeout(350);
    }
    return (await group.boundingBox())!;
  };
  for (let step = 0; step < 8 && (await centre()).width < pane.width * 0.72; step++) {
    await zoomIn.click();
    await page.waitForTimeout(400);
  }
  await centre();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(600);
};

async function scrollThreadTo(page: Page, end: "bottom" | "top"): Promise<void> {
  await page.evaluate((end) => {
    for (const node of Array.from(document.querySelectorAll("main *")))
      if (node.scrollHeight > node.clientHeight + 40 && getComputedStyle(node).overflowY !== "visible")
        node.scrollTop = end === "top" ? 0 : node.scrollHeight;
  }, end);
  await page.waitForTimeout(600);
  await page.locator("main [data-scroll-return]").evaluateAll((nodes) => nodes.forEach((node) => node.remove()));
}

const SHOTS: Shot[] = [
  { name: "homepage-dashboard", route: route("dashboard"), viewport: DESKTOP },
  { name: "homepage-dashboard-mobile", route: route("dashboard"), viewport: PHONE },
  {
    name: "homepage-inbox",
    prepare: (page, locale) => openThread(page, SOLUTION, locale, THREAD.whatsapp),
    route: route("inbox"),
    viewport: DESKTOP,
  },
  {
    name: "homepage-inbox-mobile",
    prepare: (page, locale) => openThread(page, SOLUTION, locale, THREAD.whatsapp),
    route: route("inbox"),
    viewport: PHONE,
  },
  {
    name: "homepage-record",
    prepare: (page) => openRow(page, PARTNER_ROW),
    route: records("contacts"),
    viewport: DESKTOP,
  },
  {
    name: "homepage-record-mobile",
    prepare: (page) => openRow(page, PARTNER_ROW),
    route: records("contacts"),
    viewport: PHONE,
  },
  {
    name: "homepage-pipeline",
    prepare: openPipelineView,
    route: records("deals"),
    viewport: DESKTOP,
  },
  {
    // a phone board sizes its columns to the screen so the next one always peeks in; the still is the first whole column
    clip: async (page) => boardColumns(page, 1),
    within: (page) => page.locator("main [data-group-key]").first().locator("xpath=.."),
    gutter: 6,
    name: "homepage-pipeline-mobile",
    prepare: openPipelineView,
    route: records("deals"),
    viewport: PHONE,
  },
  { name: "homepage-routines", route: route("automations"), viewport: DESKTOP },
  { name: "homepage-routines-mobile", route: route("automations"), viewport: PHONE },
  {
    name: "homepage-configure",
    prepare: (page, locale) => zoomToDealGraph(locale)(page),
    route: route("configure"),
    viewport: DESKTOP,
  },
  {
    name: "homepage-configure-mobile",
    prepare: (page, locale) => zoomToDealGraph(locale)(page),
    route: route("configure"),
    viewport: PHONE,
  },
  {
    // the unified inbox section: the whole inbox panel (list and thread), sidebar collapsed
    clip: async (page) => [page.locator("[data-slot='sidebar-inset']").first()],
    name: "homepage-thread-linkedin",
    prepare: async (page, locale) => {
      await openThread(page, SOLUTION, locale, THREAD.linkedin);
      await scrollThreadTo(page, "top");
    },
    route: route("inbox"),
    viewport: NARROW,
  },
  {
    // the human control section: the customer's message and the saved reply draft, whole cards only
    clip: async (page) => {
      // whole rows (card and avatar) of the last two messages, across the full width of the message column
      const rows = page.locator("main [data-email-header]").locator("xpath=../../..");
      const count = await rows.count();
      // and the date separator right above them, whole, when it directly precedes them; an earlier message of the same
      // day sits between them otherwise, and the still keeps to the two rows
      const before = rows.nth(count - 2).locator("xpath=preceding-sibling::*[1]");
      const separator =
        (await before.count()) > 0 &&
        (await before.evaluate((node) => node.querySelector("[data-email-header]") === null));
      return [...(separator ? [before] : []), rows.nth(count - 2), rows.nth(count - 1)];
    },
    name: "homepage-draft",
    gutter: 0,
    prepare: async (page, locale) => {
      await openThread(page, SOLUTION, locale, THREAD.draft);
      await scrollThreadTo(page, "bottom");
      await markDraft(page);
    },
    route: route("inbox"),
    viewport: DESKTOP,
  },
  {
    // the pipeline section: the first four whole board columns, from their headers to their last card
    clip: async (page) => boardColumns(page, 4),
    within: (page) => page.locator("main [data-group-key]").first().locator("xpath=.."),
    gutter: 6,
    name: "homepage-pipeline-board",
    prepare: openPipelineView,
    route: records("deals"),
    viewport: DESKTOP_WIDE,
  },
  {
    // the use-case card on LinkedIn follow-up: the contact's last message, the saved reply draft with its buttons and the
    // composer under it, whole rows only, the left part of the thread column
    clip: async (page) => {
      const draft = page
        .locator("main button")
        .filter({ hasText: label("sendDraft") })
        .last()
        .locator("xpath=ancestor::div[contains(@class,'flex-row-reverse')][1]");
      return [
        draft.locator("xpath=preceding-sibling::*[1]"),
        draft,
        page.locator("main [class*='bg-input-background'][class*='rounded-xl']").last(),
      ];
    },
    clipWidth: 500,
    gutter: 0,
    name: "homepage-usecase-draft",
    prepare: async (page) => {
      await openThreadWithDraft(page);
      await scrollThreadTo(page, "bottom");
    },
    route: linkedinRoute("inbox"),
    solution: LINKEDIN,
    viewport: THREAD_ENDING,
  },
  {
    // the use-case card on connecting your own AI: the quick connections of the key creation dialog
    clip: async (page) => [page.locator('[data-slot="dialog-content"]')],
    gutter: 16,
    name: "homepage-usecase-connect",
    prepare: (page) => openKeyDialogAlone(page),
    route: route("settings/connections"),
    viewport: DESKTOP,
  },
  {
    clip: async (page) => {
      const days = page.locator("main ol > li");
      const first = await days.evaluateAll((nodes) =>
        nodes.findIndex((node) => node.querySelector("div.text-primary") !== null),
      );
      return Array.from({ length: Math.min((await days.count()) - first, AGENDA_DAYS) }, (_, index) =>
        days.nth(first + index),
      );
    },
    clipWidth: 500,
    gutter: 0,
    name: "homepage-usecase-calendar",
    prepare: openAgenda,
    route: route("calendar"),
    viewport: DESKTOP,
  },
  {
    clip: async (page) => [
      page.locator("main table thead tr").first(),
      ...Array.from({ length: CONTACT_ROWS }, (_, index) => page.locator("main table tbody tr").nth(index)),
    ],
    clipWidth: 460,
    gutter: 0,
    name: "homepage-usecase-contacts",
    prepare: showContactColumns,
    route: records("contacts"),
    viewport: DESKTOP,
  },
  {
    clip: async (page) => [page.locator('[data-slot="dialog-content"]')],
    gutter: 16,
    name: "homepage-usecase-import",
    prepare: (page) => openImportMappingAlone(page),
    route: records("contacts"),
    viewport: DESKTOP,
  },
  {
    clip: async (page) => [page.locator('[data-slot="dialog-content"]')],
    gutter: 16,
    name: "homepage-usecase-search",
    prepare: (page) => openSearchAlone(page),
    route: records("contacts"),
    viewport: DESKTOP,
  },
  {
    clip: async (page) => {
      const rows = page.locator("main [data-email-header]").locator("xpath=../../..");
      const separator = rows.first().locator("xpath=preceding-sibling::*[1]");
      return [separator, ...(await rows.all())];
    },
    clipWidth: 440,
    gutter: 12,
    name: "homepage-usecase-team",
    prepare: (page, locale) => openThread(page, AGENCIES, locale, AGENCY_HANDOVER_THREAD),
    route: inSolution(AGENCIES)("inbox"),
    solution: AGENCIES,
    viewport: THREAD_PANEL,
    within: (page) =>
      page
        .locator("main [data-email-header]")
        .first()
        .locator("xpath=ancestor::div[contains(@class,'animate-page-result-in')][1]"),
  },
  {
    clip: async (page) => [page.locator("main section.flex.flex-col.gap-1").first().locator("xpath=..")],
    clipWidth: 440,
    gutter: 12,
    name: "homepage-usecase-whatsapp",
    prepare: (page, locale) => openThread(page, SOLUTION, locale, THREAD.whatsapp),
    route: route("inbox"),
    viewport: THREAD_PANEL,
    within: (page) =>
      page
        .locator("main section.flex.flex-col.gap-1")
        .first()
        .locator("xpath=ancestor::div[contains(@class,'animate-page-result-in')][1]"),
  },
  {
    clip: async (page) => [
      page.locator("textarea#title"),
      page.locator("#wiki-document-panel .ProseMirror ul.tight").first(),
    ],
    clipWidth: async (page) => Math.max(560, await wikiTitleClipWidth(page, 24)),
    gutter: 24,
    name: "homepage-usecase-playbook",
    prepare: openKnowledgePage,
    route: inSolution(CONSULTANTS)("wiki"),
    solution: CONSULTANTS,
    viewport: DESKTOP,
    within: (page) => page.locator("#wiki-document-panel"),
  },
  {
    // the automations section: the list header and the whole table of automations
    // header cells and rows up to the Last run column, cut on that column's edge, so the table reads at the section width
    clip: async (page) => {
      const headers = page.locator("main table thead th");
      const labels = await headers.allInnerTexts();
      const lastRun = label("lastRun");
      const end = labels.findIndex((text) => lastRun.test(text));
      const keep = end > 0 ? end : labels.length;
      return Array.from({ length: keep }, (_, index) =>
        page.locator(`main table tr > :nth-child(${index + 1})`),
      ).flatMap((cells) => [cells.first(), cells.last()]);
    },
    gutter: 0,
    name: "homepage-routines-table",
    route: route("automations"),
    viewport: DESKTOP,
  },
];

// a still never shows a loading skeleton or a toast; toasts dismiss themselves (switching a view in demo mode raises one)
async function assertSettled(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document.querySelectorAll('main [data-slot="skeleton"], main .animate-pulse, [data-sonner-toast]').length === 0,
    null,
    { timeout: 45_000 },
  );
}

async function unionBox(page: Page, nodes: Locator[], gutter = GUTTER, within?: Locator) {
  const boxes = await Promise.all(nodes.map((node) => node.boundingBox()));
  if (boxes.some((box) => !box)) throw new Error(`${page.url()}: a clip element is not visible`);
  const surface = within ? await within.boundingBox() : null;
  const left = Math.max(surface?.x ?? 0, Math.min(...boxes.map((box) => box!.x)) - gutter);
  const top = Math.max(surface?.y ?? 0, Math.min(...boxes.map((box) => box!.y)) - gutter);
  const right = Math.max(...boxes.map((box) => box!.x + box!.width)) + gutter;
  const bottom = Math.max(...boxes.map((box) => box!.y + box!.height)) + gutter;
  const viewport = page.viewportSize()!;
  const x = Math.max(0, Math.round(left));
  const y = Math.max(0, Math.round(top));
  return {
    height: Math.min(viewport.height, Math.round(bottom)) - y,
    width: Math.min(viewport.width, Math.round(right)) - x,
    x,
    y,
  };
}

async function captureLook(browser: Browser, baseUrl: string, { locale, shot, theme }: Look): Promise<Captured> {
  const key = lookKey(theme, shot.name, locale);
  const context = await newCaptureContext(
    browser,
    { locale, theme, timeZone: workspaceTimeZone((shot.solution ?? SOLUTION).id, locale) },
    shot.viewport,
  );
  try {
    const page = await openReadyPage(context, baseUrl, key, shot.route(locale));
    await closeAgentPanel(page);
    await shot.prepare?.(page, locale);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await assertSettled(page);
    const clip = shot.clip ? await unionBox(page, await shot.clip(page), shot.gutter, shot.within?.(page)) : undefined;
    if (clip && shot.clipWidth)
      clip.width = Math.min(
        clip.width,
        typeof shot.clipWidth === "number" ? shot.clipWidth : await shot.clipWidth(page),
      );
    const png = await page.screenshot({ animations: "disabled", caret: "hide", clip, type: "png" });
    const file = join(process.cwd(), "public", "captures", `${key}.png`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, new Uint8Array(png));
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    console.error(`captured ${key} ${width}x${height}`);
    return { height, sha256: sha256(png), width };
  } finally {
    await context.close();
  }
}

function writeLists(captured: Map<string, Captured>, revision: string): void {
  const names = SHOTS.map((shot) => shot.name).sort();
  const locales = [...ASSET_LOCALES].sort();
  const listed = <T>(value: (looks: Record<Theme, Captured>, label: string) => T) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        Object.fromEntries(
          locales.map((locale) => [
            locale,
            value(
              {
                dark: captured.get(lookKey("dark", name, locale))!,
                light: captured.get(lookKey("light", name, locale))!,
              },
              `${name}-${locale}`,
            ),
          ]),
        ),
      ]),
    );
  const sizes = listed(({ dark, light }, label) => {
    if (dark.height !== light.height || dark.width !== light.width)
      throw new Error(`${label}: the dark and the light still differ in size`);
    return { height: light.height, width: light.width };
  });
  const checksums = listed(({ dark, light }) => ({ dark: dark.sha256, light: light.sha256 }));
  const run = { capturedOn: new Date().toISOString().slice(0, 10), productRef: revision, sha256: checksums };

  writeFileSync(join(COMPONENT_ROOT, "homepage-captures.json"), `${JSON.stringify(sizes, null, 2)}\n`);
  writeFileSync(join(COMPONENT_ROOT, "homepage-capture-run.json"), `${JSON.stringify(run, null, 2)}\n`);
}

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index > 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const baseUrl = (argValue("--base-url") ?? "http://127.0.0.1:3000").replace(/\/+$/u, "");
  if (!isLoopbackBaseUrl(baseUrl)) throw new Error(`--base-url must point at a local demo instance, got ${baseUrl}`);
  const revision = captureRevision({
    allowDirty: process.argv.includes("--allow-dirty"),
    revision: argValue("--revision") ?? "",
  });
  const only = argValue("--only")?.split(",") ?? [];
  const locales = (argValue("--locales")?.split(",") ?? ASSET_LOCALES).map((code) => {
    const known = ASSET_LOCALES.find((locale) => locale === code);
    if (!known) throw new Error(`--locales: ${code} is not an asset locale (${ASSET_LOCALES.join(", ")})`);
    return known;
  });
  const shots = SHOTS.filter((shot) => only.length === 0 || only.includes(shot.name));
  const looks: Look[] = shots.flatMap((shot) =>
    locales.flatMap((locale) => (["light", "dark"] as const).map((theme) => ({ locale, shot, theme }))),
  );
  const captured = new Map<string, Captured>();
  const browser = await chromium.launch();

  try {
    await mapInParallel(looks, workerCount(argValue("--workers") ?? "1"), async (look) => {
      const key = lookKey(look.theme, look.shot.name, look.locale);
      captured.set(key, await withRetries(key, () => captureLook(browser, baseUrl, look)));
    });
  } finally {
    await browser.close();
  }
  if (looks.length === SHOTS.length * ASSET_LOCALES.length * 2) writeLists(captured, revision);
  else console.error("only some of the stills were captured, the lists of sizes and checksums stay as they are");
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
