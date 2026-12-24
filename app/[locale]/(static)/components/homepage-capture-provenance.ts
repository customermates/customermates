import type { AssetLocale } from "@/i18n/locale-registry";

import type { HomepageCaptureName, HomepageCaptureTheme } from "./homepage-captures";

import run from "./homepage-capture-run.json";

export const HOMEPAGE_CAPTURE_PROVENANCE = {
  authenticity: "real",
  capturedOn: run.capturedOn,
  claim: "Real Customermates interface with synthetic demo data. Not a customer workspace and not a measured result.",
  environment:
    "Isolated local instance, APP_MODE=demo, fresh PostgreSQL migrated and seeded with prisma db seed, small-business demo workspace (kleine-unternehmen for German)",
  productRef: run.productRef,
  localeRun: {
    capturedOn: "2026-11-11",
    note: "Spanish, Portuguese, Polish and Dutch captured in their own run on the demo stories written for them (workspaces pymes, pequenas-empresas, male-firmy, kleine-bedrijven), with their own people, companies and wording",
    productRef: "edf88e66d",
  },
  renderer:
    "Chromium via Playwright (scripts/capture-homepage.ts) in the page locale and the workspace time zone, device scale factor 2 or 2.5, theme set through next-themes",
} as const;

export const HOMEPAGE_CAPTURE_SHA256: Record<
  HomepageCaptureName,
  Record<AssetLocale, Record<HomepageCaptureTheme, string>>
> = run.sha256;

type CaptureEvidence = {
  clipped: boolean;
  route: string;
  scenario: string;
  viewport: { height: number; width: number };
};

export const HOMEPAGE_CAPTURE_EVIDENCE: Record<HomepageCaptureName, CaptureEvidence> = {
  "homepage-inbox": {
    clipped: false,
    route: "/[locale]/w/[workspace]/inbox",
    scenario: "WhatsApp thread with Sophie Turner (Sophie Thiele in German) selected in the unified inbox",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-record": {
    clipped: false,
    route: "/[locale]/w/[workspace]/records/[contacts]/[id]",
    scenario: "Contact record of James Finch (Jakob Fink in German) with fields, channels and cross-channel history",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-pipeline": {
    clipped: false,
    route: "/[locale]/w/[workspace]/records/[deals]",
    scenario: "Deals list in the Pipeline board view grouped by stage",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-dashboard": {
    clipped: false,
    route: "/[locale]/w/[workspace]/dashboard",
    scenario:
      "Main dashboard with open pipeline, value won in 12 months, average won deal, overdue tasks, pipeline by stage, upcoming next steps without an overdue section and won value by month",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-routines": {
    clipped: false,
    route: "/[locale]/w/[workspace]/routines",
    scenario:
      "Routines list with owners, schedules, triggers and last runs of the small-business workspace (kleine-unternehmen in German)",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-configure": {
    clipped: false,
    route: "/[locale]/w/[workspace]/configure",
    scenario: "Data model graph zoomed to the Deals list and its line items with calculated fields",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-thread-linkedin": {
    clipped: true,
    route: "/[locale]/w/[workspace]/inbox",
    scenario:
      "The whole inbox panel, thread list beside the LinkedIn conversation with Ethan Clarke (Erik Claasen in German) from its first message, sidebar collapsed, at a 1024 px window",
    viewport: { height: 1000, width: 1024 },
  },
  "homepage-draft": {
    clipped: true,
    route: "/[locale]/w/[workspace]/inbox",
    scenario:
      "The last two whole message rows of the email thread with James Finch (Jakob Fink in German): his reply and the saved reply draft with Send draft, ringed in the app's primary (the date separator above them when no earlier message of that day sits between)",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-usecase-draft": {
    clipped: true,
    route: "/[locale]/w/[workspace]/inbox",
    scenario:
      "LinkedIn sales story: the last two whole message rows of the LinkedIn thread with Rachel Dawson (Rebecca Dreyer in German), her message and the saved reply draft with its edit, delete and Send draft buttons, and the composer under them, cut to the left 500 px of the thread column in a 760 px tall window",
    viewport: { height: 760, width: 1440 },
  },
  "homepage-usecase-connect": {
    clipped: true,
    route: "/[locale]/w/[workspace]/settings/api-keys",
    scenario:
      "The Add an API key dialog of the small-business workspace on its own, without the scrim and the page behind it: the standard key and the quick connections for Claude, ChatGPT and Codex, Cursor and Gemini, opened at 1440 px and narrowed to 520 px so the choices stack as in a use-case card",
    viewport: { height: 900, width: 520 },
  },
  "homepage-usecase-calendar": {
    clipped: true,
    route: "/[locale]/w/[workspace]/calendar",
    scenario:
      "The Calendar page of the small-business workspace in the Agenda view, whole day rows from today on: the second warehouse walk and the intro call with Harbourview Hotel (Erik and Hotel Seeblick in German), the Northgate Logistics site visit, the Pinecrest mailbox check, the access point install at Maple & Finch and the deal next step of the Maple & Finch network setup, cut to the left 500 px of the list",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-usecase-contacts": {
    clipped: true,
    route: "/[locale]/w/[workspace]/records/[contacts]",
    scenario:
      "The Contacts list of the small-business workspace with the First Name, Last Name, Contact details, Job title and Decision role columns switched off in the Appearance menu, so Name and Companies lead: the table header and the first eight whole rows, cut to the left 460 px",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-usecase-import": {
    clipped: true,
    route: "/[locale]/w/[workspace]/records/[contacts]",
    scenario:
      "The Import records dialog of the Contacts list on its own, without the scrim and the page behind it: a four-row Excel workbook of new contacts (Brightwater, Harborline, Kestrel Studio, Webb & Co), its columns headed with the Contacts list labels of the page locale, on step 2 of 5, Map the columns, with every spreadsheet column matched to its Contacts field; opened at 1440 px and narrowed to 800 px",
    viewport: { height: 900, width: 800 },
  },
  "homepage-usecase-search": {
    clipped: true,
    route: "/[locale]/w/[workspace]/records/[contacts]",
    scenario:
      "The command palette on its own, without the scrim and the page behind it, after typing the last name of the partner at the law firm (Finch, Fink in German): the tasks, the deal, the contact and the company of the Maple & Finch Law account (Kanzlei Mahler & Fink in German) and the Ask Mate row; opened at 1440 px and narrowed to 800 px",
    viewport: { height: 900, width: 800 },
  },
  "homepage-usecase-team": {
    clipped: true,
    route: "/[locale]/w/[workspace]/inbox",
    scenario:
      "Agencies story: the thread column of the Kick-off and first month email thread with Ben Carlisle (Benedikt Kaiser in German), whole message rows from the first date separator to the end of the reply that hands the client to Alex (Frau Ritter), in a 1100 px wide window and cut to 440 px",
    viewport: { height: 900, width: 1100 },
  },
  "homepage-usecase-playbook": {
    clipped: true,
    route: "/[locale]/w/[workspace]/wiki",
    scenario:
      "Consultants story: the Knowledge Base page Day rates and fee options (Tagessätze und Honorarvarianten in German) with the page type, the introduction and the day rate list, cut to the left 560 px of the page column",
    viewport: { height: 900, width: 1440 },
  },
  "homepage-usecase-whatsapp": {
    clipped: true,
    route: "/[locale]/w/[workspace]/inbox",
    scenario:
      "Small-business story: the thread column of the WhatsApp conversation with Sophie Turner (Sophie Thiele in German), whole day separators and message rows, in a 1100 px wide window and cut to 440 px",
    viewport: { height: 900, width: 1100 },
  },
  "homepage-pipeline-board": {
    clipped: true,
    route: "/[locale]/w/[workspace]/records/[deals]",
    scenario: "The first four whole columns of the deals Pipeline board, from the column headers to the last card",
    viewport: { height: 900, width: 1600 },
  },
  "homepage-inbox-mobile": {
    clipped: false,
    route: "/[locale]/w/[workspace]/inbox",
    scenario: "WhatsApp thread with Sophie Turner (Sophie Thiele in German) on a phone-width viewport",
    viewport: { height: 844, width: 390 },
  },
  "homepage-record-mobile": {
    clipped: false,
    route: "/[locale]/w/[workspace]/records/[contacts]/[id]",
    scenario: "Contact record of James Finch (Jakob Fink in German) on a phone-width viewport",
    viewport: { height: 844, width: 390 },
  },
  "homepage-pipeline-mobile": {
    clipped: true,
    route: "/[locale]/w/[workspace]/records/[deals]",
    scenario:
      "The first whole column of the deals Pipeline board on a phone-width viewport, from its header to its last card",
    viewport: { height: 844, width: 390 },
  },
  "homepage-dashboard-mobile": {
    clipped: false,
    route: "/[locale]/w/[workspace]/dashboard",
    scenario: "Dashboard widgets on a phone-width viewport",
    viewport: { height: 844, width: 390 },
  },
  "homepage-routines-mobile": {
    clipped: false,
    route: "/[locale]/w/[workspace]/routines",
    scenario:
      "Routines list of the small-business workspace on a phone, the viewport narrowed to the right edge of the Owner column",
    viewport: { height: 844, width: 390 },
  },
  "homepage-configure-mobile": {
    clipped: false,
    route: "/[locale]/w/[workspace]/configure",
    scenario: "Data model graph zoomed to the Deals list on a phone-width viewport",
    viewport: { height: 844, width: 390 },
  },
};
