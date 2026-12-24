import { describe, expect, it } from "vitest";

import { MCP_TOOL_GROUPS } from "@/features/mcp-tools/tool-registry";

import { LOCALE_REGISTRY } from "@/i18n/locale-registry";
import de from "@/i18n/locales/de.json";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import fr from "@/i18n/locales/fr.json";
import it_ from "@/i18n/locales/it.json";
import nl from "@/i18n/locales/nl.json";
import pl from "@/i18n/locales/pl.json";
import pt from "@/i18n/locales/pt.json";

import {
  AGENT_CORE_TOOLSETS,
  AGENT_TOOLSET_LEXICON,
  AGENT_ON_DEMAND_TOOLSETS,
  AGENT_TOOLSET_SUMMARY,
  activeAgentToolNames,
  toolsetIndexSentence,
  toolsetsForRequest,
  toolsetsFromActivities,
  toolsetsUsedInMessages,
} from "../agent-toolset-routing";
import { AGENT_TOOLSET_TOOL_NAMES, coreToolNames, onDemandToolsetOfTool, toolNamesOfToolset } from "../agent-toolsets";

const TOOLS = [
  { name: "query_crm_records", toolset: null },
  { name: "search_docs", toolset: null },
  { name: "load_toolset", toolset: null },
  { name: "manage_data_views", toolset: "views" },
  { name: "get_messaging_threads", toolset: "messaging" },
  { name: "send_email", toolset: "messaging" },
  { name: "manage_webhooks", toolset: "webhooks" },
  { name: "manage_routines", toolset: "routines" },
  { name: "manage_team", toolset: "admin" },
  { name: "get_social_posts", toolset: "social" },
];

describe("toolset partition", () => {
  it("covers every registry group exactly once between core and on-demand sets", () => {
    const partitioned = [...AGENT_CORE_TOOLSETS, ...AGENT_ON_DEMAND_TOOLSETS]
      .filter((toolset) => !Object.hasOwn(AGENT_TOOLSET_TOOL_NAMES, toolset))
      .toSorted();
    expect(partitioned).toEqual(Object.keys(MCP_TOOL_GROUPS).toSorted());
    expect(new Set(partitioned).size).toBe(partitioned.length);
  });

  it("maps every on-demand tool to its set and every core tool to none", () => {
    for (const toolset of AGENT_ON_DEMAND_TOOLSETS)
      for (const name of toolNamesOfToolset(toolset)) expect(onDemandToolsetOfTool(name)).toBe(toolset);
    for (const name of coreToolNames()) expect(onDemandToolsetOfTool(name)).toBeNull();
    expect(coreToolNames().size).toBe(24);
    expect(coreToolNames().has("lookup_address")).toBe(true);
    expect(coreToolNames().has("check_address")).toBe(true);
    expect(coreToolNames().has("get_activities")).toBe(true);
    expect(coreToolNames().has("manage_wiki_pages")).toBe(true);
    expect(coreToolNames().has("manage_data_views")).toBe(false);
    expect(onDemandToolsetOfTool("manage_data_views")).toBe("views");
    expect(onDemandToolsetOfTool("import_crm_records")).toBe("data-transfer");
    expect(onDemandToolsetOfTool("export_crm_records")).toBe("data-transfer");
  });
});

describe("toolset lexicon", () => {
  it("has request words for every toolset in every interface language, lowercase and normalized", () => {
    for (const toolset of AGENT_ON_DEMAND_TOOLSETS) {
      const lexicon = AGENT_TOOLSET_LEXICON[toolset];
      expect(Object.keys(lexicon).toSorted(), toolset).toEqual([...Object.keys(LOCALE_REGISTRY), "any"].toSorted());
      for (const locale of Object.keys(LOCALE_REGISTRY) as Array<keyof typeof LOCALE_REGISTRY>)
        expect(lexicon[locale].length, `${toolset} ${locale}`).toBeGreaterThan(0);
      for (const term of Object.values(lexicon).flat())
        expect(term, `${toolset} ${term}`).toBe(term.toLocaleLowerCase("en-US").normalize("NFKC"));
    }
  });
});

describe("toolsetsForRequest", () => {
  it("starts unattended routines with core tools even when reusable instructions mention other capabilities", () => {
    const text =
      '<routine_trigger event="record.updated" />\nRead records. Do not send messages or change roles or routines.';
    expect([...toolsetsForRequest({ text, pageRoute: null, surface: "routine" })]).toEqual([]);
    expect([...toolsetsForRequest({ text, pageRoute: null, surface: "chat" })]).toEqual([
      "messaging",
      "routines",
      "admin",
    ]);
  });
  it("discovers personal detail layout controls in all application locales", () => {
    for (const text of [
      "Change my detail layout",
      "Feld anheften",
      "Masquer le champ",
      "Ocultar campo",
      "Nascondi campo",
    ])
      expect(toolsetsForRequest({ text, pageRoute: null }).has("views")).toBe(true);
    expect(onDemandToolsetOfTool("manage_record_detail_layout")).toBe("views");
    expect(onDemandToolsetOfTool("manage_calendar")).toBe("views");
  });
  it("loads bulk import and export only when a request asks for them", () => {
    for (const text of [
      "Import these 300 contacts",
      "Exportiere die Firmenliste",
      "Exporta la lista de contactos",
      "Importer ce fichier CSV",
      "Esporta i contatti",
    ])
      expect(toolsetsForRequest({ text, pageRoute: null }).has("data-transfer")).toBe(true);
    expect(toolsetsForRequest({ text: "Find the Cursor provider", pageRoute: null }).has("data-transfer")).toBe(false);
  });
  it("finds the tools of a page by the name the page has in every interface language", () => {
    for (const [locale, messages] of Object.entries({ de, en, es, fr, it: it_, nl, pl, pt })) {
      const { automations, dashboard, inbox } = messages.NavigationBar;
      for (const [name, toolset] of [
        [automations, "routines"],
        [dashboard, "widgets"],
        [inbox, "messaging"],
      ] as const)
        expect([...toolsetsForRequest({ text: name, pageRoute: null })], `${locale}: ${name}`).toContain(toolset);
    }
  });
  it("loads record configuration tools for stable contexts regardless of route or label", () => {
    for (const reference of [
      { kind: "dataModel" as const },
      { kind: "recordType" as const, typeId: "11111111-1111-4111-8111-111111111111" },
      {
        kind: "record" as const,
        typeId: "11111111-1111-4111-8111-111111111111",
        recordId: "22222222-2222-4222-8222-222222222222",
      },
    ]) {
      expect([
        ...toolsetsForRequest({ text: "Change this", pageRoute: null, contexts: [{ reference, label: "Renamed" }] }),
      ]).toEqual(["record-model"]);
    }
  });

  it("routes by user vocabulary in English and German", () => {
    expect([...toolsetsForRequest({ text: "Reply to the email from ACME", pageRoute: null })]).toEqual(["messaging"]);
    expect([...toolsetsForRequest({ text: "Erstelle eine Routine, die jeden Morgen läuft", pageRoute: null })]).toEqual(
      ["routines"],
    );
    expect([...toolsetsForRequest({ text: "Add a KPI chart to my dashboard", pageRoute: null })]).toEqual(["widgets"]);
    expect([...toolsetsForRequest({ text: "Lade Anna als Teammitglied ein", pageRoute: null })]).toEqual(["admin"]);
    expect([...toolsetsForRequest({ text: "Update my current view", pageRoute: null })]).toEqual(["views"]);
    expect([...toolsetsForRequest({ text: "Passe meine aktuelle Ansicht an", pageRoute: null })]).toEqual(["views"]);
    expect([
      ...toolsetsForRequest({ text: "Show the deals in a calendar view by close date", pageRoute: null }),
    ]).toEqual(["views"]);
    expect([...toolsetsForRequest({ text: "Erstelle eine Kalenderansicht der Aufgaben", pageRoute: null })]).toEqual([
      "views",
    ]);
    expect([...toolsetsForRequest({ text: "What is in my calendar tomorrow?", pageRoute: null })]).toEqual([
      "messaging",
    ]);
    expect([...toolsetsForRequest({ text: "Add a map widget of our customers", pageRoute: null })]).toEqual([
      "widgets",
    ]);
  });

  it("routes by user vocabulary in Spanish, French and Italian", () => {
    const route = (text: string) => [...toolsetsForRequest({ text, pageRoute: null })];

    expect(route("Responde al correo de ACME")).toEqual(["messaging"]);
    expect(route("Réponds au courriel d'ACME")).toEqual(["messaging"]);
    expect(route("Rispondi all'ultimo messaggio di ACME")).toEqual(["messaging"]);
    expect(route("Crea una rutina que se ejecute cada mañana")).toEqual(["routines"]);
    expect(route("Crée une automatisation qui tourne chaque matin")).toEqual(["routines"]);
    expect(route("Crea un promemoria ricorrente ogni settimana")).toEqual(["routines"]);
    expect(route("Añade un gráfico al tablero")).toEqual(["widgets"]);
    expect(route("Ajoute un graphique au tableau de bord")).toEqual(["widgets"]);
    expect(route("Aggiungi un grafico al cruscotto")).toEqual(["widgets"]);
    expect(route("Invita a Ana como miembro del equipo")).toEqual(["admin"]);
    expect(route("Change la devise du champ Montant")).toEqual(["record-model"]);
    expect(route("Cambia il ruolo di Marco")).toEqual(["admin"]);
    expect(route("Muestra el perfil de LinkedIn de Ana")).toEqual(["social"]);
  });

  it("routes by the current page and strips the locale prefix", () => {
    expect([...toolsetsForRequest({ text: "What is this?", pageRoute: "/de/settings/webhooks" })]).toEqual([
      "webhooks",
      "admin",
    ]);
    expect([...toolsetsForRequest({ text: "Summarize this", pageRoute: "/en/inbox" })]).toEqual(["messaging"]);
    expect([...toolsetsForRequest({ text: "Only show my tasks here", pageRoute: "/en/calendar" })]).toEqual([
      "views",
      "messaging",
    ]);
    expect([
      ...toolsetsForRequest({
        text: "Only show records with deals",
        pageRoute:
          "/en/records/10000000-0000-4000-8000-000000000011?view=__all__&viewSurface=records:10000000-0000-4000-8000-000000000011&viewAction=update",
      }),
    ]).toEqual(["views", "record-model"]);
    expect([
      ...toolsetsForRequest({
        text: "Nur Änderungen anzeigen",
        pageRoute:
          "/de/records/10000000-0000-4000-8000-000000000011/00000000-0000-4000-8000-000000000001?view=__all__&viewSurface=entity-timeline&viewAction=update",
      }),
    ]).toEqual(["views", "record-model"]);
  });

  it("routes a selected data view context without relying on localized prompt text", () => {
    expect([
      ...toolsetsForRequest({
        text: "Bitte so ändern",
        pageRoute: null,
        contexts: [
          {
            reference: {
              kind: "dataView",
              surfaceKey: "records:10000000-0000-4000-8000-000000000011",
              viewKey: "11111111-1111-4111-8111-111111111111",
              requestedAction: "update",
            },
            label: "Qualifizierte Kontakte",
          },
        ],
      }),
    ]).toEqual(["views"]);
  });

  it("keeps a plain records question on the core set", () => {
    expect(toolsetsForRequest({ text: "How many open deals do we have?", pageRoute: "/en/wiki" }).size).toBe(0);
  });

  it("does not load messaging for words that only shape the answer or refer to this conversation", () => {
    for (const text of [
      "How many deals are in the Negotiation stage right now? Reply with the number.",
      "Antworte nur mit der Zahl der offenen Deals.",
      "Responde solo con el número de tratos abiertos.",
      "Réponds uniquement avec le nombre d'affaires ouvertes.",
      "Rispondi solo con il numero di trattative aperte.",
      "Summarize this conversation and draft a proposal outline for ACME.",
      "Fasse unsere Unterhaltung zusammen und erstelle einen Entwurf für ACME.",
    ])
      expect([...toolsetsForRequest({ text, pageRoute: null })], text).toEqual([]);
  });

  it("keeps pipeline, revenue and scheduling vocabulary of a CRM on the core set", () => {
    for (const text of [
      "How many prospects are in the pipeline?",
      "What is our monthly recurring revenue from engagement fees?",
      "Schedule a call with Anna next week.",
      "Wie hoch ist der wiederkehrende Umsatz laut Zeitplan?",
    ])
      expect([...toolsetsForRequest({ text, pageRoute: null })], text).toEqual([]);
  });

  it("matches a term only where a word starts, so it is not found inside another word", () => {
    for (const text of [
      "Determine the deal owner for ACME.",
      "Prüfe die Kontrolle der Rechnungen.",
      "Mark the volatile accounts as at risk.",
    ])
      expect([...toolsetsForRequest({ text, pageRoute: null })], text).toEqual([]);
    expect([...toolsetsForRequest({ text: "Show the messages in my inbox", pageRoute: null })]).toEqual(["messaging"]);
    expect([...toolsetsForRequest({ text: "Verschiebe die Termine von Anna", pageRoute: null })]).toEqual([
      "messaging",
    ]);
    expect([...toolsetsForRequest({ text: "Riassumi gli ultimi messaggi di ACME", pageRoute: null })]).toEqual([
      "messaging",
    ]);
    expect([...toolsetsForRequest({ text: "Reply to the e-mail from ACME", pageRoute: null })]).toEqual(["messaging"]);
  });
});

describe("toolsetsFromActivities", () => {
  it("re-enables the sets a conversation already used", () => {
    const toolsets = toolsetsFromActivities([
      { kind: "messages.read" },
      { kind: "team.manage" },
      { kind: "views.configure" },
      { kind: "records.read" },
      { kind: "generic", consequence: { action: "salesList.save" } },
    ]);
    expect([...toolsets].toSorted()).toEqual(["admin", "messaging", "social", "views"]);
  });
});

describe("activeAgentToolNames", () => {
  it("starts from the core set plus the requested sets", () => {
    expect(activeAgentToolNames({ tools: TOOLS, initialToolsets: [], messages: [] })).toEqual([
      "query_crm_records",
      "search_docs",
      "load_toolset",
    ]);
    expect(activeAgentToolNames({ tools: TOOLS, initialToolsets: ["webhooks"], messages: [] })).toContain(
      "manage_webhooks",
    );
    expect(activeAgentToolNames({ tools: TOOLS, initialToolsets: ["views"], messages: [] })).toContain(
      "manage_data_views",
    );
  });

  it("adds a set once load_toolset was called or one of its tools was used earlier in the turn", () => {
    const messages = [
      {
        role: "assistant",
        content: [{ type: "tool-call", toolName: "load_toolset", input: { toolset: "messaging" } }],
      },
      { role: "assistant", content: [{ type: "tool-call", toolName: "manage_routines", input: { action: "list" } }] },
    ];
    const active = activeAgentToolNames({ tools: TOOLS, initialToolsets: [], messages });
    expect(active).toContain("send_email");
    expect(active).toContain("manage_routines");
    expect(active).not.toContain("manage_team");
    expect(active).not.toContain("get_social_posts");
  });

  it("keeps the loader in the list once every set is loaded, so the cached tool prefix stays the same", () => {
    const active = activeAgentToolNames({
      tools: TOOLS,
      initialToolsets: [...AGENT_ON_DEMAND_TOOLSETS],
      messages: [],
    });
    expect(active).toContain("load_toolset");
    expect(activeAgentToolNames({ tools: TOOLS, initialToolsets: ["messaging"], messages: [] })).toContain(
      "load_toolset",
    );
  });

  it("ignores malformed tool calls and unknown sets", () => {
    const messages = [
      {
        role: "assistant",
        content: [{ type: "tool-call", toolName: "load_toolset", input: { toolset: "spaceships" } }],
      },
      { role: "assistant", content: "plain text" },
      { role: "user", content: [{ type: "text", text: "hi" }] },
    ];
    expect(toolsetsUsedInMessages(messages, () => null).size).toBe(0);
  });
});

describe("toolsetIndexSentence", () => {
  it("names every on-demand set and the loader", () => {
    const sentence = toolsetIndexSentence();
    for (const toolset of AGENT_ON_DEMAND_TOOLSETS) expect(sentence).toContain(toolset);
    expect(sentence).toContain("load_toolset");
  });

  it("separates the sets already loaded from the ones still loadable", () => {
    const sentence = toolsetIndexSentence(["messaging"]);
    expect(sentence).toContain("Already loaded for this turn: messaging.");
    expect(sentence).toContain("not loaded yet");
    expect(sentence).toContain("never for a set that is already loaded");
    expect(sentence).not.toContain(`messaging (${AGENT_TOOLSET_SUMMARY.messaging})`);
  });

  it("stops offering the loader once every set is loaded", () => {
    const sentence = toolsetIndexSentence([...AGENT_ON_DEMAND_TOOLSETS]);
    expect(sentence).toContain("nothing left to load");
    expect(sentence).not.toContain("load_toolset");
  });
});

describe("short request words", () => {
  const toolsets = (text: string) => [...toolsetsForRequest({ text, pageRoute: null, contexts: [] })];

  it("match a whole word or its plural, not the start of a longer word", () => {
    expect(toolsets("What postal address is stored on Haldern?")).not.toContain("social");
    expect(toolsets("Show my latest posts")).toContain("social");
    expect(toolsets("Draft a LinkedIn post")).toContain("social");
    expect(toolsets("Send a mail to Ada")).toContain("messaging");
  });
});
