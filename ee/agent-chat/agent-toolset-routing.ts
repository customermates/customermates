import { agentViewRequestTarget } from "./agent-page-context";
import type { AgentContextAttachment } from "./agent-context";
import type { LocaleCode } from "@/i18n/locale-registry";

export const AGENT_CORE_TOOLSETS = ["records", "workspace", "wiki", "docs", "support"] as const;
export const AGENT_ON_DEMAND_TOOLSETS = [
  "record-model",
  "views",
  "data-transfer",
  "messaging",
  "social",
  "widgets",
  "webhooks",
  "routines",
  "admin",
] as const;

export const AGENT_CORE_TOOL_NAMES = ["get_activities"] as const;

export type AgentOnDemandToolset = (typeof AGENT_ON_DEMAND_TOOLSETS)[number];

export const LOAD_TOOLSET_TOOL_NAME = "load_toolset";
export const ANALYZE_RECORDS_TOOL_NAME = "analyze_records";

export const AGENT_TOOLSET_SUMMARY: Record<AgentOnDemandToolset, string> = {
  "record-model": "configure CRM types, fields, relationships, calculations, access presets and operation recovery",
  views:
    "saved views, filters, sorting, grouping, personal detail pins, hidden fields and ordering, and the personal Calendar page and its subscription URLs",
  "data-transfer": "export a whole list as a JSON document and import or update up to 100 records of one list from one",
  messaging: "inbox, email, chat, calendar and connected messaging accounts",
  social: "LinkedIn, Instagram, posts, profiles, engagement and Sales Navigator",
  widgets: "dashboard widgets",
  webhooks: "webhooks and their deliveries",
  routines: "routines: scheduled or event-driven automations",
  admin: "team members, roles, record access and profile",
};

export const AGENT_TOOLSET_LEXICON: Record<AgentOnDemandToolset, Record<LocaleCode | "any", readonly string[]>> = {
  "record-model": {
    any: [],
    en: [
      "record type",
      "data model",
      "create a list",
      "create projects",
      "calculated field",
      "rollup",
      "lookup field",
      "weighted pipeline",
      "saved pricing",
      "currency",
    ],
    de: ["datenmodell", "datensatztyp", "berechnetes feld", "währung"],
    es: ["modelo de datos", "moneda"],
    fr: ["modèle de données", "devise"],
    it: ["modello dati", "valuta"],
    pt: ["modelo de dados", "tipo de registro", "campo calculado", "moeda"],
    pl: ["model danych", "typ rekordu", "pole obliczane", "waluta"],
    nl: ["datamodel", "recordtype", "berekend veld", "valuta"],
  },
  views: {
    any: ["kanban"],
    en: [
      "pin field",
      "pin the",
      "hide field",
      "detail layout",
      "record details",
      "saved view",
      "current view",
      "new view",
      "my view",
      "create a view",
      "update a view",
      "delete a view",
      "calendar view",
      "calendar layout",
      "calendar page",
      "date source",
    ],
    de: [
      "detailansicht",
      "feld anheften",
      "feld ausblenden",
      "gespeicherte ansicht",
      "aktuelle ansicht",
      "neue ansicht",
      "meine ansicht",
      "ansicht erstellen",
      "ansicht löschen",
      "kalenderansicht",
      "kalenderlayout",
      "kalenderseite",
      "datumsquelle",
    ],
    es: [
      "vista de detalle",
      "ocultar campo",
      "vista guardada",
      "vista actual",
      "nueva vista",
      "mi vista",
      "crear una vista",
      "vista de calendario",
      "fuente de fechas",
    ],
    fr: [
      "fiche détaillée",
      "masquer le champ",
      "vue enregistrée",
      "vue actuelle",
      "nouvelle vue",
      "ma vue",
      "créer une vue",
      "vue calendrier",
      "source de dates",
    ],
    it: [
      "dettagli del record",
      "nascondi campo",
      "vista salvata",
      "vista attuale",
      "nuova vista",
      "mia vista",
      "crea una vista",
      "vista calendario",
      "fonte di date",
    ],
    pt: [
      "detalhes do registro",
      "ocultar campo",
      "visualização salva",
      "visualização atual",
      "nova visualização",
      "minha visualização",
      "criar uma visualização",
      "visualização de calendário",
      "fonte de datas",
    ],
    pl: [
      "szczegóły rekordu",
      "ukryj pole",
      "zapisany widok",
      "bieżący widok",
      "nowy widok",
      "mój widok",
      "utwórz widok",
      "widok kalendarza",
      "źródło dat",
    ],
    nl: [
      "recorddetails",
      "veld verbergen",
      "opgeslagen weergave",
      "huidige weergave",
      "nieuwe weergave",
      "mijn weergave",
      "weergave maken",
      "kalenderweergave",
      "datumbron",
    ],
  },
  "data-transfer": {
    any: ["csv", "json"],
    en: ["import", "export", "migrate", "migration", "bulk", "backup"],
    de: ["importier", "exportier", "import", "export", "migration", "migrier", "sicherung"],
    es: ["importa", "exporta", "migra", "copia de seguridad"],
    fr: ["import", "export", "migr", "sauvegarde"],
    it: ["importa", "esporta", "migra", "backup"],
    pt: ["importa", "exporta", "migra", "backup"],
    pl: ["import", "eksport", "migrac", "kopia zapasowa"],
    nl: ["import", "export", "migr", "back-up"],
  },
  messaging: {
    any: ["whatsapp", "telegram"],
    en: ["email", "e-mail", "mail", "inbox", "thread", "message", "calendar", "meeting"],
    de: ["nachricht", "posteingang", "termin", "kalender"],
    es: ["correo", "bandeja de entrada", "mensaje", "calendario", "reunión"],
    fr: ["courriel", "boîte de réception", "messagerie", "calendrier", "réunion", "rendez-vous"],
    it: [
      "posta elettronica",
      "posta in arrivo",
      "casella di posta",
      "messaggio",
      "messaggi",
      "calendario",
      "riunione",
      "appuntamento",
    ],
    pt: ["e-mail", "caixa de entrada", "mensagem", "calendário", "reunião"],
    pl: ["e-mail", "skrzynka odbiorcza", "wiadomość", "kalendarz", "spotkanie"],
    nl: ["e-mail", "inbox", "bericht", "agenda", "afspraak", "vergadering"],
  },
  social: {
    any: ["linkedin", "instagram", "sales navigator"],
    en: ["post", "profile", "connection request", "lead list", "follower"],
    de: ["kontaktanfrage", "profil", "beitrag"],
    es: ["publicación", "perfil", "solicitud de conexión", "seguidores", "lista de leads"],
    fr: ["publication", "profil", "demande de connexion", "abonnés", "liste de leads"],
    it: ["pubblicazione", "profilo", "richiesta di collegamento", "lista di lead"],
    pt: ["publicação", "perfil", "solicitação de conexão", "seguidores", "lista de leads"],
    pl: ["post", "profil", "zaproszenie do kontaktów", "obserwujący", "lista leadów"],
    nl: ["bericht op linkedin", "profiel", "connectieverzoek", "volgers", "leadlijst"],
  },
  widgets: {
    any: ["widget", "dashboard", "kpi"],
    en: ["chart", "tile"],
    de: ["diagramm", "kachel"],
    es: ["gráfico", "tablero", "panel"],
    fr: ["graphique", "tableau de bord", "tuile"],
    it: ["grafico", "cruscotto", "riquadro"],
    pt: ["gráfico", "painel"],
    pl: ["wykres", "kafelek", "pulpit"],
    nl: ["grafiek", "tegel"],
  },
  webhooks: {
    any: ["webhook", "endpoint"],
    en: ["delivery"],
    de: ["zustellung"],
    es: ["entrega"],
    fr: ["livraison"],
    it: ["consegna"],
    pt: ["entrega"],
    pl: ["dostarczenie"],
    nl: ["levering"],
  },
  routines: {
    any: ["cron"],
    en: ["routine", "automation", "automate", "every morning", "every week", "every day", "remind me"],
    de: ["automatisch", "automatisier", "jeden morgen", "jede woche", "jeden tag", "erinnere mich"],
    es: ["rutina", "automatiza", "automátic", "cada mañana", "cada semana", "cada día", "recuérdame"],
    fr: ["automatis", "automatique", "chaque matin", "chaque semaine", "chaque jour", "tous les jours", "rappelle-moi"],
    it: ["automatizza", "automatic", "automazion", "ogni mattina", "ogni settimana", "ogni giorno", "ricordami"],
    pt: ["rotina", "automatiza", "automátic", "automaç", "toda manhã", "toda semana", "todo dia", "me lembre"],
    pl: ["rutyna", "automaty", "każdego ranka", "co tydzień", "codziennie", "przypomnij mi"],
    nl: ["routine", "automatis", "elke ochtend", "elke week", "elke dag", "herinner me"],
  },
  admin: {
    any: ["avatar"],
    en: ["team member", "teammate", "invite", "role", "permission", "rename", "workspace setting", "my name"],
    de: ["teammitglied", "einladen", "rolle", "berechtigung", "umbenennen", "einstellung"],
    es: [
      "miembro del equipo",
      "invita",
      "roles",
      "permiso",
      "cambiar el nombre",
      "renombrar",
      "configuración",
      "mi nombre",
    ],
    fr: ["membre de l'équipe", "inviter", "rôle", "autorisation", "renommer", "paramètres", "mon nom"],
    it: ["membro del team", "invita", "ruolo", "permesso", "rinominare", "impostazioni", "il mio nome"],
    pt: ["membro da equipe", "convidar", "função", "permissão", "renomear", "configurações", "meu nome"],
    pl: ["członek zespołu", "zaproś", "rola", "uprawnieni", "zmień nazwę", "ustawienia", "moje imię"],
    nl: ["teamlid", "uitnodigen", "rol", "rechten", "hernoemen", "instellingen", "mijn naam"],
  },
};

const TOOLSET_TERMS = new Map(
  AGENT_ON_DEMAND_TOOLSETS.map((toolset) => [toolset, Object.values(AGENT_TOOLSET_LEXICON[toolset]).flat()]),
);

const VIEW_TERMS = TOOLSET_TERMS.get("views") ?? [];

function withoutViewTerms(text: string): string {
  return VIEW_TERMS.reduce((current, term) => current.replaceAll(term, " ".repeat(term.length)), text);
}

const TOOLSET_ROUTES: Record<AgentOnDemandToolset, readonly string[]> = {
  "record-model": ["/records", "/configure"],
  views: ["/calendar"],
  "data-transfer": [],
  messaging: ["/inbox", "/calendar"],
  social: ["/social"],
  widgets: ["/dashboard"],
  webhooks: ["/settings/webhooks"],
  routines: ["/automations", "/routines"],
  admin: ["/settings"],
};

const ACTIVITY_KIND_TOOLSETS: Record<string, AgentOnDemandToolset> = {
  views: "views",
  messages: "messaging",
  accounts: "messaging",
  widgets: "widgets",
  webhooks: "webhooks",
  routines: "routines",
  team: "admin",
  profile: "admin",
};

const ACTIVITY_KIND_EXACT_TOOLSETS: Record<string, AgentOnDemandToolset> = {
  "workspace.configure": "admin",
};

const CONSEQUENCE_ACTION_TOOLSETS: Record<string, AgentOnDemandToolset> = {
  "social.invite": "social",
  "social.accept": "social",
  "social.cancel": "social",
  "salesList.save": "social",
  "external.manage": "social",
};

export function isAgentOnDemandToolset(value: unknown): value is AgentOnDemandToolset {
  return typeof value === "string" && (AGENT_ON_DEMAND_TOOLSETS as readonly string[]).includes(value);
}

type AgentToolsetLookup = (toolName: string) => AgentOnDemandToolset | null;

function normalizeText(value: string): string {
  return value.toLocaleLowerCase("en-US").normalize("NFKC");
}

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

const SHORT_TERM_LENGTH = 4;

function endsWordAt(text: string, end: number): boolean {
  if (!WORD_CHARACTER.test(text.charAt(end))) return true;
  return text.charAt(end) === "s" && !WORD_CHARACTER.test(text.charAt(end + 1));
}

function startsWordIn(text: string, term: string): boolean {
  for (let index = text.indexOf(term); index !== -1; index = text.indexOf(term, index + 1)) {
    if (
      !WORD_CHARACTER.test(text.charAt(index - 1)) &&
      (term.length > SHORT_TERM_LENGTH || endsWordAt(text, index + term.length))
    )
      return true;
  }
  return false;
}

export function toolsetsForRequest(args: {
  text: string;
  pageRoute: string | null;
  contexts?: readonly AgentContextAttachment[];
  surface?: "chat" | "routine";
}): Set<AgentOnDemandToolset> {
  if (args.surface === "routine") return new Set();
  const text = normalizeText(args.text);
  const route = args.pageRoute ? normalizeText(args.pageRoute).replace(/^\/[a-z]{2}(?=\/|$)/, "") : "";
  const matched = new Set<AgentOnDemandToolset>();
  if (agentViewRequestTarget(args.pageRoute).kind === "target") matched.add("views");
  if (args.contexts?.some((context) => context.reference.kind === "dataView")) matched.add("views");
  if (args.contexts?.some((context) => context.reference.kind === "widget")) matched.add("widgets");
  if (
    args.contexts?.some(
      ({ reference }) =>
        ["dataModel", "recordType", "recordField", "widget"].includes(reference.kind) ||
        (reference.kind === "record" && "typeId" in reference),
    )
  )
    matched.add("record-model");
  const outsideViewTerms = withoutViewTerms(text);
  for (const toolset of AGENT_ON_DEMAND_TOOLSETS) {
    const searched = toolset === "views" ? text : outsideViewTerms;
    if (TOOLSET_TERMS.get(toolset)?.some((term) => startsWordIn(searched, term))) matched.add(toolset);
    if (route && TOOLSET_ROUTES[toolset].some((prefix) => route === prefix || route.startsWith(`${prefix}/`)))
      matched.add(toolset);
  }
  return matched;
}

export function toolsetsFromActivities(
  activities: readonly { kind: string; consequence?: { action?: string } | null }[],
): Set<AgentOnDemandToolset> {
  const matched = new Set<AgentOnDemandToolset>();
  for (const activity of activities) {
    const exact = ACTIVITY_KIND_EXACT_TOOLSETS[activity.kind];
    if (exact) matched.add(exact);
    const byPrefix = ACTIVITY_KIND_TOOLSETS[activity.kind.split(".")[0] ?? ""];
    if (byPrefix) matched.add(byPrefix);
    const byAction = activity.consequence?.action ? CONSEQUENCE_ACTION_TOOLSETS[activity.consequence.action] : null;
    if (byAction) matched.add(byAction);
  }
  return matched;
}

type PromptLike = readonly unknown[] | undefined;

function toolCallsIn(messages: PromptLike): { toolName: string; input: unknown }[] {
  const calls: { toolName: string; input: unknown }[] = [];
  for (const message of messages ?? []) {
    const content = (message as { content?: unknown })?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const candidate = part as { type?: unknown; toolName?: unknown; input?: unknown };
      if (candidate?.type === "tool-call" && typeof candidate.toolName === "string")
        calls.push({ toolName: candidate.toolName, input: candidate.input });
    }
  }
  return calls;
}

export function toolsetsUsedInMessages(messages: PromptLike, toolsetOf: AgentToolsetLookup): Set<AgentOnDemandToolset> {
  const matched = new Set<AgentOnDemandToolset>();
  for (const call of toolCallsIn(messages)) {
    if (call.toolName === LOAD_TOOLSET_TOOL_NAME) {
      const toolset = (call.input as { toolset?: unknown } | null)?.toolset;
      if (isAgentOnDemandToolset(toolset)) matched.add(toolset);
      continue;
    }
    const toolset = toolsetOf(call.toolName);
    if (toolset) matched.add(toolset);
  }
  return matched;
}

export function activeAgentToolNames(args: {
  tools: readonly { name: string; toolset: string | null }[];
  initialToolsets: readonly string[];
  messages: PromptLike;
}): string[] {
  const toolsetOf: AgentToolsetLookup = (toolName) => {
    const toolset = args.tools.find((tool) => tool.name === toolName)?.toolset ?? null;
    return isAgentOnDemandToolset(toolset) ? toolset : null;
  };
  const active = new Set<AgentOnDemandToolset>(args.initialToolsets.filter(isAgentOnDemandToolset));
  for (const toolset of toolsetsUsedInMessages(args.messages, toolsetOf)) active.add(toolset);
  return args.tools
    .filter((tool) => !isAgentOnDemandToolset(tool.toolset) || active.has(tool.toolset))
    .map((tool) => tool.name);
}

export function toolsetIndexSentence(loadedToolsets: readonly string[] = []): string {
  const loaded = AGENT_ON_DEMAND_TOOLSETS.filter((toolset) => loadedToolsets.includes(toolset));
  const loadable = AGENT_ON_DEMAND_TOOLSETS.filter((toolset) => !loadedToolsets.includes(toolset));
  const always =
    "Tool sets: records, workspace, Knowledge Base, documentation, interface and support tools are always in your list.";
  const already = loaded.length > 0 ? ` Already loaded for this turn: ${loaded.join(", ")}.` : "";
  if (loadable.length === 0)
    return `${always}${already} Every on-demand set is loaded, so there is nothing left to load.`;

  const sets = loadable.map((toolset) => `${toolset} (${AGENT_TOOLSET_SUMMARY[toolset]})`).join("; ");
  return `${always}${already} These sets are not loaded yet: ${sets}. When a request needs one of them, call ${LOAD_TOOLSET_TOOL_NAME} with the set's name first, and never for a set that is already loaded; a loaded set stays available for the rest of the turn.`;
}
