import type { z } from "zod";
import type { AgentRetrievalCharge, AgentUsageService } from "@/ee/agent-chat/agent-usage.service";
import type { CreateWikiPagesInteractor } from "@/features/wiki/create-wiki-pages.interactor";
import type { AppLocale } from "@/i18n/locale-registry";
import type { WikiWebsiteCrawlRepo } from "./wiki-website-crawl.repo";
import type { WikiCrawlRecord, WikiSourceRecord } from "./wiki-website-crawl.service";
import type { WikiSynthesisCandidate, WikiSynthesisReviewDecision } from "./wiki-synthesis-review";
import type { StoredWikiSynthesisTopic, WikiSynthesisDraft, WikiSynthesisRole } from "./wiki-synthesis.schema";
import type { WikiSynthesisSkipReason } from "@/features/wiki/wiki-crawl-progress.schema";
import type { WikiCrawlCategory } from "./website-discovery";
import type { WikiSynthesisBrief, WikiSynthesisBriefSource } from "./wiki-synthesis-brief";

import { UserAccessor } from "@/core/base/user-accessor";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { MINUTE_MS } from "@/core/utils/date";
import { classifyMetered } from "@/ee/agent-chat/classifier/metered";
import { classifierReservationMicrocents } from "@/ee/agent-chat/classifier/classifier-reservation";
import { JEV_MODEL_ID, type ClassifierFailure } from "@/ee/agent-chat/classifier/jev-runner";
import { AGENT_MODELS } from "@/ee/agent-chat/model-catalog";
import { wikiLanguageConflicts } from "@/features/wiki/wiki-language";
import { wikiPageMarkdownLink } from "@/features/wiki/wiki-links";
import { hasInvalidWikiPageLinks } from "@/features/wiki/wiki-markdown-links";
import { WIKI_TITLE_MAX_LENGTH, WIKI_WHEN_TO_USE_MAX_LENGTH, wikiPageKindIssue } from "@/features/wiki/wiki.schema";
import { getTranslator } from "@/i18n/get-translator";
import { appLocaleOrDefault } from "@/i18n/locale-registry";
import { env } from "@/env";
import { WORKSPACE_SETUP_BUDGETS } from "@/ee/workspace-setup/workspace-setup-spend";
import { encodePromptJson } from "@/ee/workspace-setup/workspace-setup-prompts";

import { crawlDedupeKey } from "./website-discovery";
import { wikiSourceHeadings } from "./wiki-source-inventory";
import { wikiSourcePlanningPassages } from "./wiki-source-planning-passages";
import { wikiSynthesisSectionMarkdown } from "./wiki-synthesis-markdown";
import { generateStructuredObject, structuredCallWorstCaseMicrocents } from "@/ee/agent-chat/structured-model-call";
import {
  invalidWikiSynthesisEvidence,
  wikiSynthesisReviewDecision,
  wikiSynthesisReviewRequest,
  WIKI_SYNTHESIS_REVIEW_TIMEOUT_MS,
} from "./wiki-synthesis-review";
import {
  WIKI_SYNTHESIS_BRIEF_PLAN_INSTRUCTION,
  WIKI_SYNTHESIS_EXTEND_PLAN_INSTRUCTION,
  WIKI_SYNTHESIS_INITIAL_PLAN_INSTRUCTION,
  WIKI_SYNTHESIS_PAGE_INSTRUCTION,
  WIKI_SYNTHESIS_PLAN_INSTRUCTION,
  wikiSynthesisTitleLanguage,
  wikiSynthesisRoleGuidance,
} from "./wiki-synthesis-grounding";
import {
  WIKI_SYNTHESIS_FOUNDATION_ROLES,
  WIKI_SYNTHESIS_MAX_OUTLINE,
  WIKI_SYNTHESIS_MAX_PAGES,
  WIKI_SYNTHESIS_MAX_STORED_TOPICS,
  WIKI_SYNTHESIS_MAX_TOPIC_SOURCES,
  WikiSynthesisBriefPlanSchema,
  WikiSynthesisDraftSchema,
  WikiSynthesisPlanSchema,
} from "./wiki-synthesis.schema";

const WIKI_SYNTHESIS_REPAIR_INSTRUCTION =
  "Your previous answer was rejected. Return a corrected complete answer that fixes these problems:";
const PAGE_SOURCE_BUDGET_CHARACTERS = 120_000;
const INVENTORY_ENTRY_MAX_CHARACTERS = 2_000;
const WIKI_SYNTHESIS_MAX_REPAIRS = 2;
const REQUIRED_ROLES = [...WIKI_SYNTHESIS_FOUNDATION_ROLES, "operating_guide"] as const;
const ROLE_ORDER: Record<WikiSynthesisRole, number> = {
  company_overview: 0,
  customers_and_use_cases: 1,
  sales_messaging: 2,
  voice_and_tone: 3,
  offering: 4,
  faq: 5,
  competitor: 6,
  procedure: 7,
  operating_guide: 8,
};
const FALLBACK_CATEGORIES: Record<WikiSynthesisRole, WikiCrawlCategory[]> = {
  company_overview: ["about"],
  customers_and_use_cases: ["customers", "about"],
  sales_messaging: ["product", "customers"],
  voice_and_tone: ["about", "product"],
  offering: ["pricing", "product"],
  faq: ["help"],
  competitor: ["product", "pricing", "about"],
  procedure: ["help"],
  operating_guide: ["about"],
};

const TOPIC_TAKEN = new Error("Knowledge Base synthesis topic was settled by another delivery.");
const TOPIC_CLAIM_STALE_MS = 20 * MINUTE_MS;
const TOPIC_WAIT_MS = 12 * MINUTE_MS;
const TOPIC_POLL_MS = 2_000;
const REVIEW_RETRY_DELAYS_MS = [2_000, 6_000] as const;
const TRANSIENT_REVIEW_FAILURES = new Set<ClassifierFailure | "unanswered">([
  "rateLimited",
  "unavailable",
  "timeout",
  "network",
]);

type Sources = { list: WikiSourceRecord[]; byId: Map<string, WikiSourceRecord>; keys: Map<string, string> };
type Metered<T> = { value: T; charge: AgentRetrievalCharge | null };
type SynthesizedPage = { title: string; kind: WikiSynthesisCandidate["kind"]; whenToUse?: string; markdown: string };
type TopicOutcome = { kind: "skipped"; reason: WikiSynthesisSkipReason } | { kind: "page"; page: SynthesizedPage };
type Refusal = Extract<WikiSynthesisSkipReason, "credits" | "aiUnavailable">;
type ReviewOutcome = WikiSynthesisReviewDecision | { kind: "refused"; reason: Refusal };

function languageName(locale: AppLocale) {
  return new Intl.DisplayNames(["en"], { type: "language" }).of(locale) ?? locale;
}

function failureName(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

function pageKind(role: WikiSynthesisRole, whenToUse: string): WikiSynthesisCandidate["kind"] {
  if (role === "operating_guide") return "guide";
  return role === "procedure" && whenToUse ? "procedure" : "knowledge";
}

export type WikiSynthesisTranslate = (key: string, values?: Record<string, string>) => string;

function homepageSource(crawl: WikiCrawlRecord, sources: Sources) {
  const homeKey = crawlDedupeKey(crawl.homepageUrl);
  return sources.list.find((source) => homeKey !== null && crawlDedupeKey(source.url) === homeKey) ?? sources.list[0];
}

function savedTopicPages(crawl: WikiCrawlRecord) {
  return (crawl.topics ?? []).flatMap(({ title, status, pageId }) =>
    status === "created" && pageId ? [{ title, pageId }] : [],
  );
}

export function wikiOwnerSections(
  topic: Pick<StoredWikiSynthesisTopic, "addressForm" | "competitor">,
  t: WikiSynthesisTranslate,
) {
  const address = topic.addressForm === "formal" ? t("address.formal") : t("address.informal");
  const lead = topic.addressForm ? [`## ${t("address.heading")}\n\n${address} ${t("address.source")}`] : [];
  const competitor = topic.competitor;
  const questions = competitor
    ? [
        t("competitor.offer", { competitor }),
        t("competitor.wins", { competitor }),
        t("competitor.losses", { competitor }),
        t("competitor.response", { competitor }),
      ]
    : [];
  const tail = competitor
    ? [`## ${t("competitor.heading")}\n\n${questions.map((question) => `- ${question}`).join("\n")}`]
    : [];
  return { lead, tail };
}

function guideLinkSections(
  topic: StoredWikiSynthesisTopic,
  savedPages: Array<{ title: string; pageId: string }>,
  t: WikiSynthesisTranslate,
): string[] {
  if (topic.role !== "operating_guide" || savedPages.length === 0) return [];
  return [
    `## ${t("pagesHeading")}\n\n${savedPages.map(({ title, pageId }) => `- ${wikiPageMarkdownLink(title, pageId)}`).join("\n")}`,
  ];
}

export class WikiWebsiteSynthesisService extends UserAccessor {
  private readonly warnings: string[] = [];

  constructor(
    private repo: WikiWebsiteCrawlRepo,
    private usage: Pick<
      AgentUsageService,
      | "prepareRetrieval"
      | "reserveRetrieval"
      | "settleRetrieval"
      | "retrievalRefusal"
      | "reserveWorkspacePlatform"
      | "settlePlatformRetrieval"
    >,
    private createPages: Pick<CreateWikiPagesInteractor, "invoke">,
    private briefs: Pick<WikiSynthesisBriefSource, "brief">,
  ) {
    super();
  }

  drainWarnings(): string[] {
    return this.warnings.splice(0);
  }

  private async load(crawlId: string) {
    const crawl = await this.repo.getCrawl(crawlId);
    if (!crawl) throw new Error("Knowledge Base website crawl not found.");
    return crawl;
  }

  private async sources(crawlId: string): Promise<Sources> {
    const list = (await this.repo.listSources(crawlId)).sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
    return {
      list,
      byId: new Map(list.map((source) => [source.id, source])),
      keys: new Map(list.map((source, index) => [`s${index + 1}`, source.id])),
    };
  }

  private async reserve(
    crawl: WikiCrawlRecord,
    worstCaseMicrocents: number,
    model: string,
  ): Promise<
    | { ok: true; reservedMicrocents: number; settle: (charge: AgentRetrievalCharge | null) => Promise<void> }
    | { ok: false; reason: Refusal }
  > {
    if (crawl.payer === "workspaceSetup") {
      const reserved = await this.usage.reserveWorkspacePlatform({
        companyId: this.companyId,
        purpose: WORKSPACE_SETUP_BUDGETS.build.purpose,
        model,
        worstCaseMicrocents,
        capMicrocents: WORKSPACE_SETUP_BUDGETS.build.capMicrocents,
      });
      if (reserved.status !== "reserved")
        return { ok: false, reason: reserved.status === "cap" ? "credits" : "aiUnavailable" };
      return {
        ok: true,
        reservedMicrocents: Math.max(1, worstCaseMicrocents),
        settle: (charge) => this.usage.settlePlatformRetrieval({ reservationId: reserved.id, charge }),
      };
    }
    const grant = await this.usage.prepareRetrieval(crawl.userId, new Date(), "wikiSynthesis");
    const reservation = grant ? await this.usage.reserveRetrieval({ grant, worstCaseMicrocents, model }) : null;
    if (!reservation) {
      const refusal = await this.usage.retrievalRefusal(crawl.userId, worstCaseMicrocents);
      return { ok: false, reason: refusal === "credits" ? "credits" : "aiUnavailable" };
    }
    return {
      ok: true,
      reservedMicrocents: reservation.reservedMicrocents,
      settle: (charge) => this.usage.settleRetrieval({ reservation, charge }),
    };
  }

  private async metered<T>(
    crawl: WikiCrawlRecord,
    worstCaseMicrocents: number,
    model: string,
    run: () => Promise<Metered<T>>,
  ): Promise<{ ok: true; value: T } | { ok: false; reason: Refusal }> {
    const reservation = await this.reserve(crawl, worstCaseMicrocents, model);
    if (!reservation.ok) return reservation;
    let charge: AgentRetrievalCharge | null = {
      model,
      inputTokens: 0,
      costMicrocents: reservation.reservedMicrocents,
      costSource: "estimated",
    };
    try {
      const result = await run();
      charge = result.charge;
      return { ok: true, value: result.value };
    } finally {
      await reservation.settle(charge);
    }
  }

  private async generate<T>(crawl: WikiCrawlRecord, schema: z.ZodType<T>, system: string, prompt: string) {
    const model = AGENT_MODELS.wikiSynthesis;
    let lastFailure: string | undefined;
    let rejection: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const attemptPrompt = rejection ? `${prompt}\n${WIKI_SYNTHESIS_REPAIR_INSTRUCTION} ${rejection}` : prompt;
      const result = await this.metered(
        crawl,
        structuredCallWorstCaseMicrocents(model, system, attemptPrompt),
        model.modelId,
        async () => {
          const call = await generateStructuredObject({
            label: "Website import",
            model,
            schema,
            system,
            prompt: attemptPrompt,
          });
          if (call.failure) {
            lastFailure = call.rejection ? `${call.failure} ${call.rejection}` : call.failure;
            rejection = call.rejection;
          }
          return { value: call.output, charge: call.charge };
        },
      );
      if (!result.ok) return result;
      if (result.value !== null) return result;
    }
    if (lastFailure) this.warnings.push(lastFailure);
    return { ok: true as const, value: null };
  }

  async plan(crawlId: string, giveUp = false): Promise<number | "wait"> {
    const crawl = await this.load(crawlId);
    if (crawl.status !== "synthesizing") return 0;
    if (crawl.topics) return crawl.topics.length;
    const state = await this.briefs.brief(crawl, giveUp);
    if (state.status === "wait") return "wait";
    if (state.status === "cancelled") {
      await this.repo.storePlannedTopics(crawlId, [], "cancelled");
      return 0;
    }
    const brief = state.status === "ready" ? state.brief : null;
    const sources = await this.sources(crawlId);
    const imported = await this.importedSourceIds(sources.list);
    const existingTitles = await this.repo.listPageTitles();
    const passages = wikiSourcePlanningPassages(sources.list);
    const headings = wikiSourceHeadings(sources.list);
    const locale = appLocaleOrDefault(crawl.locale);
    const inventory = sources.list.map((source, index) =>
      encodePromptJson({
        key: `s${index + 1}`,
        imported: imported.has(source.id),
        url: source.url,
        title: source.title,
        category: source.category,
        headings: (headings.get(source.id) ?? []).slice(0, 12),
        passages: passages.get(source.id) ?? [],
      }).slice(0, INVENTORY_ENTRY_MAX_CHARACTERS),
    );
    const system = [
      WIKI_SYNTHESIS_PLAN_INSTRUCTION,
      wikiSynthesisTitleLanguage(languageName(locale)),
      brief
        ? WIKI_SYNTHESIS_BRIEF_PLAN_INSTRUCTION
        : crawl.mode === "initial"
          ? WIKI_SYNTHESIS_INITIAL_PLAN_INSTRUCTION
          : WIKI_SYNTHESIS_EXTEND_PLAN_INSTRUCTION,
      `Plan at most ${brief ? WIKI_SYNTHESIS_MAX_STORED_TOPICS : WIKI_SYNTHESIS_MAX_PAGES} pages.`,
    ].join(" ");
    const prompt = [
      `Knowledge Base language: ${languageName(locale)}.`,
      `Website: ${crawl.homepageUrl}`,
      existingTitles.length ? `Existing Knowledge Base pages: ${encodePromptJson(existingTitles.slice(0, 200))}` : "",
      ...(brief
        ? [
            `Required pages: ${encodePromptJson(
              brief.topics.map(({ key, title, role, outline, competitor }) => ({
                key,
                title,
                role,
                outline,
                ...(competitor ? { competitor } : {}),
              })),
            )}`,
            `Additional roles: ${encodePromptJson(brief.extraRoles)}`,
          ]
        : []),
      "Inventory, one source per line:",
      ...inventory,
    ]
      .filter(Boolean)
      .join("\n");

    let topics: StoredWikiSynthesisTopic[];
    let refusal: Refusal | null = null;
    if (brief) {
      const plan = await this.generate(crawl, WikiSynthesisBriefPlanSchema, system, prompt);
      if (!plan.ok) refusal = plan.reason;
      topics = plan.ok
        ? await this.normalizeBriefPlan(crawl, sources, plan.value?.topics ?? [], existingTitles, brief)
        : [];
    } else {
      const plan = await this.generate(crawl, WikiSynthesisPlanSchema, system, prompt);
      if (!plan.ok) refusal = plan.reason;
      topics = plan.ok && plan.value ? await this.normalizePlan(crawl, sources, plan.value.topics, existingTitles) : [];
    }
    await this.repo.storePlannedTopics(crawlId, topics, topics.length === 0 ? (refusal ?? "synthesis") : null);
    return (await this.load(crawlId)).topics?.length ?? 0;
  }

  private async normalizePlan(
    crawl: WikiCrawlRecord,
    sources: Sources,
    planned: Array<{ title: string; role: WikiSynthesisRole; sources: string[] }>,
    existingTitles: readonly string[],
  ): Promise<StoredWikiSynthesisTopic[]> {
    const initial = crawl.mode === "initial";
    const singular = new Set<WikiSynthesisRole>(REQUIRED_ROLES);
    const homepage = homepageSource(crawl, sources);
    const taken = new Set(existingTitles.map((title) => title.trim().toLocaleLowerCase()));
    const roles = new Set<WikiSynthesisRole>();
    const topics: StoredWikiSynthesisTopic[] = [];
    const add = (title: string, role: WikiSynthesisRole, sourceIds: string[]) => {
      const trimmed = title.trim().slice(0, WIKI_TITLE_MAX_LENGTH);
      const key = trimmed.toLocaleLowerCase();
      if (!trimmed || taken.has(key) || sourceIds.length === 0) return;
      if (!initial && singular.has(role)) return;
      if (singular.has(role) && roles.has(role)) return;
      taken.add(key);
      roles.add(role);
      topics.push({
        title: trimmed,
        role,
        sourceIds: [...new Set(sourceIds)].slice(0, WIKI_SYNTHESIS_MAX_TOPIC_SOURCES),
        status: "pending",
      });
    };
    for (const topic of planned) {
      const sourceIds = topic.sources.flatMap((source) => sources.keys.get(source.trim()) ?? []);
      add(topic.title, topic.role, sourceIds.length || topic.role !== "operating_guide" ? sourceIds : [homepage.id]);
    }
    if (initial && homepage) {
      const companySources = [
        homepage.id,
        ...sources.list.filter(({ category }) => category === "about" || category === "customers").map(({ id }) => id),
      ];
      const t = await getTranslator(appLocaleOrDefault(crawl.locale), "WikiSetup.generated");
      const titles: Record<(typeof REQUIRED_ROLES)[number], string> = {
        company_overview: t("roles.company_overview"),
        customers_and_use_cases: t("roles.customers_and_use_cases"),
        sales_messaging: t("roles.sales_messaging"),
        voice_and_tone: t("roles.voice_and_tone"),
        operating_guide: t("roles.operating_guide"),
      };
      for (const role of REQUIRED_ROLES) if (!roles.has(role)) add(titles[role], role, companySources);
    }
    const required = topics.filter(({ role }) => singular.has(role));
    const rest = topics.filter(({ role }) => !singular.has(role)).slice(0, WIKI_SYNTHESIS_MAX_PAGES - required.length);
    return [...required, ...rest].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
  }

  private async normalizeBriefPlan(
    crawl: WikiCrawlRecord,
    sources: Sources,
    planned: Array<{ key: string; title: string; role: WikiSynthesisRole; sources: string[] }>,
    existingTitles: readonly string[],
    brief: WikiSynthesisBrief,
  ): Promise<StoredWikiSynthesisTopic[]> {
    const homepage = homepageSource(crawl, sources);
    if (!homepage) return [];
    const taken = new Set(existingTitles.map((title) => title.trim().toLocaleLowerCase()));
    const topics: StoredWikiSynthesisTopic[] = [];
    const cited = (keys: string[]) => keys.flatMap((key) => sources.keys.get(key.trim()) ?? []);
    const fallback = (role: WikiSynthesisRole) => [
      homepage.id,
      ...sources.list.filter(({ category }) => FALLBACK_CATEGORIES[role].includes(category)).map(({ id }) => id),
    ];
    const add = (
      title: string,
      role: WikiSynthesisRole,
      sourceIds: string[],
      extra: Pick<StoredWikiSynthesisTopic, "setupKey" | "outline" | "competitor" | "addressForm">,
    ) => {
      const trimmed = title.trim().slice(0, WIKI_TITLE_MAX_LENGTH);
      const key = trimmed.toLocaleLowerCase();
      if (!trimmed || taken.has(key) || topics.length >= WIKI_SYNTHESIS_MAX_STORED_TOPICS) return false;
      taken.add(key);
      topics.push({
        title: trimmed,
        role,
        sourceIds: [...new Set(sourceIds.length ? sourceIds : fallback(role))].slice(
          0,
          WIKI_SYNTHESIS_MAX_TOPIC_SOURCES,
        ),
        status: "pending",
        ...Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== undefined)),
      });
      return true;
    };
    const address = brief.addressForm ?? undefined;
    const required = new Set(brief.topics.map(({ key }) => key));
    for (const topic of brief.topics.slice(0, WIKI_SYNTHESIS_MAX_STORED_TOPICS - 1)) {
      const match = planned.find((entry) => entry.key.trim() === topic.key);
      add(topic.title, topic.role, match ? cited(match.sources) : [], {
        setupKey: topic.key,
        outline: topic.outline.length ? topic.outline.slice(0, WIKI_SYNTHESIS_MAX_OUTLINE) : undefined,
        competitor: topic.competitor,
        addressForm: topic.role === "voice_and_tone" ? address : undefined,
      });
    }
    const guide = planned.find((entry) => entry.role === "operating_guide" && !required.has(entry.key.trim()));
    const t = await getTranslator(appLocaleOrDefault(crawl.locale), "WikiSetup.generated");
    const guideSources = guide ? cited(guide.sources) : [];
    if (!(guide && add(guide.title, "operating_guide", guideSources, { addressForm: address })))
      add(t("roles.operating_guide"), "operating_guide", [homepage.id], { addressForm: address });
    const allowed = new Set(brief.extraRoles);
    const room = Math.max(0, WIKI_SYNTHESIS_MAX_PAGES - topics.length);
    let added = 0;
    for (const entry of planned) {
      if (added >= room) break;
      if (required.has(entry.key.trim()) || !allowed.has(entry.role)) continue;
      const sourceIds = cited(entry.sources);
      if (sourceIds.length && add(entry.title, entry.role, sourceIds, {})) added += 1;
    }
    return topics.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
  }

  private async importedSourceIds(sources: WikiSourceRecord[]) {
    const imported = new Set<string>();
    for (const source of sources) {
      const page = await this.repo.findImportedPage(source.url);
      if (page?.sourceContentHash === source.contentHash) imported.add(source.id);
    }
    return imported;
  }

  async writeTopic(crawlId: string, index: number): Promise<void> {
    const crawl = await this.load(crawlId);
    const topic = crawl.topics?.[index];
    if (crawl.status !== "synthesizing" || !topic) return;
    if (!(await this.repo.claimSynthesisTopic(crawlId, index, new Date(Date.now() - TOPIC_CLAIM_STALE_MS)))) {
      await this.waitForTopic(crawlId, index);
      return;
    }

    let outcome: TopicOutcome;
    try {
      outcome = await this.synthesizeTopic(crawl, topic);
    } catch (error) {
      this.warnings.push(`Website import topic ${index + 1} failed: ${failureName(error)}.`);
      outcome = { kind: "skipped", reason: "error" };
    }
    if (outcome.kind === "skipped" && (topic.addressForm || topic.competitor)) {
      const page = await this.ownerPage(crawl, topic);
      if (page) outcome = { kind: "page", page };
    }
    if (outcome.kind === "skipped") {
      await this.repo.settleSynthesisTopic(crawlId, index, { status: "skipped", skipReason: outcome.reason });
      return;
    }
    const page = outcome.page;
    try {
      const saved = await runInTransaction(async () => {
        const created = await this.createPages.invoke({ requireEmpty: false, pages: [page] });
        if (!created.ok) return false;
        if (!(await this.repo.settleSynthesisTopic(crawlId, index, { status: "created", pageId: created.data[0].id })))
          throw TOPIC_TAKEN;
        return true;
      });
      if (saved) return;
    } catch (error) {
      if (error === TOPIC_TAKEN) return;
      this.warnings.push(`Website import topic ${index + 1} could not be saved: ${failureName(error)}.`);
    }
    await this.repo.settleSynthesisTopic(crawlId, index, { status: "skipped", skipReason: "persistence" });
  }

  private async waitForTopic(crawlId: string, index: number) {
    const deadline = Date.now() + TOPIC_WAIT_MS;
    while (Date.now() < deadline) {
      const crawl = await this.load(crawlId);
      if (crawl.status !== "synthesizing" || crawl.topics?.[index]?.status !== "writing") return;
      await new Promise((resolve) => setTimeout(resolve, TOPIC_POLL_MS));
    }
  }

  private async synthesizeTopic(crawl: WikiCrawlRecord, topic: StoredWikiSynthesisTopic): Promise<TopicOutcome> {
    const locale = appLocaleOrDefault(crawl.locale);
    const sources = await this.sources(crawl.id);
    const cited = topic.sourceIds.flatMap((id) => sources.byId.get(id) ?? []);
    const keyOf = new Map([...sources.keys].map(([key, id]) => [id, key]));
    const savedPages = savedTopicPages(crawl);
    const perSource = Math.floor(PAGE_SOURCE_BUDGET_CHARACTERS / Math.max(1, cited.length));
    const system = `${WIKI_SYNTHESIS_PAGE_INSTRUCTION} ${wikiSynthesisRoleGuidance(topic.role)}`;
    const basePrompt = [
      `Knowledge Base language: ${languageName(locale)}.`,
      `Page title: ${topic.title}`,
      savedPages.length ? `Other Knowledge Base pages: ${encodePromptJson(savedPages.map(({ title }) => title))}` : "",
      topic.competitor ? `Competitor: ${encodePromptJson(topic.competitor)}` : "",
      topic.outline?.length
        ? `Planned sections: ${encodePromptJson(topic.outline)}. Use them as section headings where the cited sources support them and turn the rest into gaps.`
        : "",
      "Cited sources:",
      ...cited.map(
        (source) =>
          `<source key="${keyOf.get(source.id)}" url=${encodePromptJson(source.url)}>\n${source.text
            .slice(0, perSource)
            .replaceAll("</source", "< /source")}\n</source>`,
      ),
    ]
      .filter(Boolean)
      .join("\n\n");
    const reviewSources = new Map(cited.map((source) => [source.id, { text: source.text.slice(0, perSource) }]));

    const draft = (feedback: string | null) =>
      this.generate(
        crawl,
        WikiSynthesisDraftSchema,
        system,
        feedback
          ? `${basePrompt}\n\nYour previous draft was rejected. Rewrite the whole page and fix:\n${feedback}`
          : basePrompt,
      );
    const candidateOf = (value: WikiSynthesisDraft): WikiSynthesisCandidate => {
      const whenToUse = value.whenToUse.trim().slice(0, WIKI_WHEN_TO_USE_MAX_LENGTH);
      return {
        title: topic.title,
        kind: pageKind(topic.role, whenToUse),
        ...(topic.role === "procedure" && whenToUse ? { whenToUse } : {}),
        sourceIds: topic.sourceIds,
        sections: value.sections
          .filter(({ heading, content }) => heading.trim() && content.trim())
          .map((section) => ({
            heading: section.heading.trim(),
            content: section.content.trim(),
            evidence: section.evidence.map(({ source, quote }) => ({
              sourceId: sources.keys.get(source.trim()) ?? source,
              quote,
            })),
          })),
        gaps: value.gaps.map((gap) => gap.trim()).filter((gap) => gap && !wikiLanguageConflicts(gap, locale)),
      };
    };
    const problems = (candidate: WikiSynthesisCandidate) => {
      const invalid = new Set(invalidWikiSynthesisEvidence(candidate, reviewSources));
      candidate.sections.forEach((section, index) => {
        if (wikiLanguageConflicts(`${section.heading}\n${section.content}`, locale)) invalid.add(index);
      });
      return [...invalid];
    };

    const first = await draft(null);
    if (!first.ok) return { kind: "skipped", reason: first.reason };
    if (!first.value) return { kind: "skipped", reason: "generation" };
    let candidate = candidateOf(first.value);
    let repairs = WIKI_SYNTHESIS_MAX_REPAIRS;
    const repair = async (feedback: string[]): Promise<Refusal | null> => {
      repairs -= 1;
      const repaired = await draft(feedback.join("\n"));
      if (!repaired.ok) return repaired.reason;
      if (repaired.value) candidate = candidateOf(repaired.value);
      return null;
    };

    for (;;) {
      const invalid = problems(candidate);
      if (invalid.length > 0 && repairs > 0) {
        const feedback = invalid.map(
          (index) =>
            `- Section "${candidate.sections[index].heading}": copy every evidence quote exactly from its cited source text and write the content in ${languageName(locale)}.`,
        );
        const refused = await repair(feedback);
        if (refused) return { kind: "skipped", reason: refused };
        continue;
      }
      candidate = { ...candidate, sections: candidate.sections.filter((_, index) => !invalid.includes(index)) };
      if (candidate.sections.length === 0) return { kind: "skipped", reason: "evidence" };

      const decision = await this.review(crawl, candidate, reviewSources, locale);
      if (decision.kind === "refused") return { kind: "skipped", reason: decision.reason };
      if (decision.kind === "supported") break;
      if (decision.kind === "unavailable") return { kind: "skipped", reason: "reviewUnavailable" };
      if (repairs > 0) {
        const feedback = decision.issues.map(({ section, decision: verdict }) =>
          section === null
            ? `- The title, procedure trigger or gaps are ${verdict}: keep only what the evidence supports.`
            : `- Section "${candidate.sections[section].heading}" is ${verdict}: ${
                verdict === "qualified"
                  ? "restore the source's attribution, conditions, status and limitations."
                  : "remove every claim its own evidence does not support."
              }`,
        );
        const refused = await repair(feedback);
        if (refused) return { kind: "skipped", reason: refused };
        continue;
      }
      if (decision.issues.some(({ section }) => section === null)) return { kind: "skipped", reason: "review" };
      const rejected = new Set(decision.issues.map(({ section }) => section));
      candidate = { ...candidate, sections: candidate.sections.filter((_, index) => !rejected.has(index)) };
      if (candidate.sections.length === 0) return { kind: "skipped", reason: "review" };
      break;
    }

    const t = await getTranslator(locale, "WikiSetup.generated");
    const owner = wikiOwnerSections(topic, t);
    const markdown = [
      ...owner.lead,
      ...candidate.sections.map(({ heading, content }) => `## ${heading}\n\n${wikiSynthesisSectionMarkdown(content)}`),
      ...owner.tail,
      ...guideLinkSections(topic, savedPages, t),
      `## ${t("sourcesHeading")}\n\n${cited
        .map((source) => `- <${source.url}> (${source.fetchedAt.toISOString().slice(0, 10)})`)
        .join("\n")}`,
      ...(candidate.gaps.length
        ? [`## ${t("gapsHeading")}\n\n${candidate.gaps.map((gap) => `- ${gap}`).join("\n")}`]
        : []),
    ].join("\n\n");
    if (hasInvalidWikiPageLinks(markdown, env.BASE_URL)) return { kind: "skipped", reason: "generation" };
    const procedure =
      candidate.kind === "procedure" &&
      wikiPageKindIssue({ kind: "procedure", whenToUse: candidate.whenToUse ?? null, markdown }) === null;
    return {
      kind: "page",
      page: {
        title: candidate.title,
        kind: candidate.kind === "procedure" && !procedure ? "knowledge" : candidate.kind,
        ...(procedure ? { whenToUse: candidate.whenToUse } : {}),
        markdown,
      },
    };
  }

  private async ownerPage(crawl: WikiCrawlRecord, topic: StoredWikiSynthesisTopic): Promise<SynthesizedPage | null> {
    const t = await getTranslator(appLocaleOrDefault(crawl.locale), "WikiSetup.generated");
    const owner = wikiOwnerSections(topic, t);
    const markdown = [...owner.lead, ...owner.tail, ...guideLinkSections(topic, savedTopicPages(crawl), t)].join(
      "\n\n",
    );
    if (!markdown || hasInvalidWikiPageLinks(markdown, env.BASE_URL)) return null;
    return { title: topic.title, kind: pageKind(topic.role, ""), markdown };
  }

  private async review(
    crawl: WikiCrawlRecord,
    candidate: WikiSynthesisCandidate,
    sources: ReadonlyMap<string, { text: string }>,
    locale: AppLocale,
  ): Promise<ReviewOutcome> {
    const request = wikiSynthesisReviewRequest(candidate, sources, locale);
    if (!request) {
      this.warnings.push(`Website import review for ${JEV_MODEL_ID} does not fit its context, even as cited passages.`);
      return { kind: "unavailable" };
    }
    const failures: Array<ClassifierFailure | "unanswered"> = [];
    for (let attempt = 0; attempt <= REVIEW_RETRY_DELAYS_MS.length; attempt += 1) {
      const result = await this.metered(
        crawl,
        classifierReservationMicrocents(request.spec, request.state),
        JEV_MODEL_ID,
        async () => {
          const {
            result: answer,
            charge,
            failure,
          } = await classifyMetered("wiki_synthesis_review", request.spec, request.state, "jev", {
            timeoutMs: WIKI_SYNTHESIS_REVIEW_TIMEOUT_MS,
          });
          return {
            value: { decision: wikiSynthesisReviewDecision(request, answer), failure },
            charge: charge && {
              model: JEV_MODEL_ID,
              inputTokens: 0,
              costMicrocents: charge.costMicrocents,
              costSource: charge.measured ? ("measured" as const) : ("estimated" as const),
            },
          };
        },
      );
      if (!result.ok) return { kind: "refused", reason: result.reason };
      if (result.value.decision.kind !== "unavailable") return result.value.decision;
      const failure = result.value.failure ?? "unanswered";
      failures.push(failure);
      const delay = REVIEW_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) break;
      if (TRANSIENT_REVIEW_FAILURES.has(failure)) await new Promise((resolve) => setTimeout(resolve, delay));
      else if (failures.length >= 2) break;
    }
    this.warnings.push(
      `Website import review by ${JEV_MODEL_ID} was unanswered after ${failures.length} attempts (${failures.join(", ")}).`,
    );
    return { kind: "unavailable" };
  }

  async settle(crawlId: string): Promise<void> {
    const crawl = await this.load(crawlId);
    if (crawl.status !== "synthesizing") return;
    const topics = (crawl.topics ?? []).map(({ claimedAt: _claimedAt, ...topic }) =>
      topic.status === "pending" || topic.status === "writing"
        ? { ...topic, status: "skipped" as const, skipReason: "error" as const }
        : topic,
    );
    const usable = topics.some(({ status }) => status === "created") || crawl.importedPages > 0;
    const refused =
      topics.length > 0 && topics.every(({ skipReason }) => skipReason === "credits" || skipReason === "aiUnavailable");
    const refusal = topics.some(({ skipReason }) => skipReason === "aiUnavailable") ? "aiUnavailable" : "credits";
    await this.repo.claimCrawl(crawlId, ["synthesizing"], {
      status: usable ? "completed" : "failed",
      topics,
      failureReason: usable ? null : (crawl.failureReason ?? (refused ? refusal : "synthesis")),
      finishedAt: new Date(),
    });
  }
}
