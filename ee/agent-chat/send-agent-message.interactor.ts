import { randomUUID } from "node:crypto";
import type { z } from "zod";
import * as ErrorReporter from "@/core/observability/server";
import { headers } from "next/headers";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { rolePermits } from "@/core/base/permission.service";
import { resolveRequestOrigin } from "@/core/config/request-origin";
import { isInteractorFailure, type Validated } from "@/core/validation/validation.utils";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";
import { env } from "@/env";

import { resolveUserLocale } from "@/i18n/user-locale";
import { Action, AgentConversationOrigin, Resource } from "@/generated/prisma";

import {
  SendAgentMessageSchema,
  clientSafeAgentMessageParts,
  hasRenderableAgentMessageParts,
  type AgentMessagePart,
  type SendAgentMessageData,
  partsToText,
} from "./agent-chat.schema";
import {
  AgentContextAttachmentSchema,
  agentContextAttachmentsEqual,
  agentContextProviderPrefix,
  agentContextsFromMessageParts,
  isAgentFileContext,
  type AgentContextAttachment,
} from "./agent-context";
import {
  AGENT_ATTACHED_TEXT_MAX_CHARS,
  AGENT_ATTACHMENT_HEADROOM_BYTES,
  agentAttachmentContextBytes,
  NO_AGENT_ATTACHMENTS,
  planAgentAttachments,
  type AgentAttachmentPlan,
} from "./agent-attachments";
import type { AgentChatFileService } from "./agent-chat-file.service";
import type { AgentTurnFile } from "./agent-native-files";
import type { AgentRunContext } from "./agent-run-context";
import type { AgentUsageService } from "./agent-usage.service";
import type { AgentConversationRepo } from "./agent-conversation.repo";
import { AGENT_RUN_LEASE_MS, decideAgentTurnAdmission, type AgentTurnRequestSnapshot } from "./agent-turn-request";
import type { AgentTemplateRules } from "./agent-template-rules";
import { agentSystemPromptParts, routineTriggerEventOf } from "./system-prompt";
import { agentToolDefinitionsForToolsets, agentToolDefinitionsForTurn } from "./agent-tools";
import { toolsetsForRequest, toolsetsFromActivities } from "./agent-toolset-routing";
import { AgentActivityDescriptorSchema, type AgentActivityDescriptor } from "./agent-activity";
import { agentAdmissionContextBytes, conservativeAgentInitialContextBytes } from "./agent-provider-context";
import { renderAgentSchemaDigest } from "./agent-schema-digest";
import { agentPageContextPrefix } from "./agent-page-context";
import { AGENT_REPLAY_COUNT, budgetAgentReplayHistory } from "./agent-replay-budget";
import {
  isAgentModelKey,
  resolveAdvancedAgentModel,
  resolveAgentModel,
  SHIPPED_AGENT_MODEL_KEY,
} from "./model-catalog";
import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { DiscoverRecordTypesInteractor } from "@/features/records/discover-record-types.interactor";
import {
  fail,
  failConflict,
  failNotFound,
  failRateLimit,
  failUnavailable,
} from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { GetWikiCatalogInteractor } from "@/features/wiki/get-wiki-catalog.interactor";
import type { UserService } from "@/features/user/user.service";
import { AppErrorCode, appErrorDetails } from "@/core/errors/app-errors";
import { memberName } from "@/core/utils/member-name";
import { agentContextTokensToBytes, agentWebSearchReserveMicrocents } from "./agent-budget-policy";
import { agentMicrocentsFromStorage } from "./agent-credit-policy";
import { agentWebSearchCallLimit } from "./agent-web-search";
import { serializeAgentWikiCatalog } from "./agent-wiki-context";
import { userWebsiteHomepages } from "./user-website-homepages";

type AdmittedAgentRun = { disposition: "run"; externalRunId: string; standardByUsage: boolean } & Omit<
  AgentRunContext,
  "appBaseUrl"
>;
type AgentInvocationMode = "interactive" | "routine";
type AgentTurnAttachments = { plan: AgentAttachmentPlan; contextBytes: number };

export type SendAgentMessageResult =
  | AdmittedAgentRun
  | {
      disposition: "completedReplay";
      conversationId: string;
      userMessageId: string;
      clientRequestId: string;
      assistantMessage: {
        id: string;
        parts: AgentMessagePart[];
        createdAt: Date;
      };
      terminalCode: NonNullable<AgentTurnRequestSnapshot["terminalCode"]>;
      stopReason: AgentTurnRequestSnapshot["stopReason"];
      affectedResources: AgentTurnRequestSnapshot["affectedResources"];
    }
  | {
      disposition: "running" | "atCapacity" | "failed" | "uncertain" | "conflict";
      clientRequestId: string;
      conversationId?: string;
      userMessageId?: string;
      retryAllowed: boolean;
    };

function withStoredFileDetails(
  contexts: readonly AgentContextAttachment[],
  files: readonly AgentTurnFile[],
): AgentContextAttachment[] {
  return contexts.map((context) => {
    const file = isAgentFileContext(context) ? files.find((entry) => entry.id === context.reference.fileId) : null;
    if (!file) return context;
    return AgentContextAttachmentSchema.parse({
      reference: { kind: "file", fileId: file.id, mimeType: file.mimeType, size: file.size },
      label: file.name,
    });
  });
}

function fileIdsInMessages(messages: readonly { role: string; parts: unknown }[]): string[] {
  return messages
    .filter((message) => message.role === "user")
    .flatMap((message) =>
      agentContextsFromMessageParts(message.parts).flatMap((context) =>
        isAgentFileContext(context) ? [context.reference.fileId] : [],
      ),
    );
}

function activitiesInMessages(messages: readonly { parts: unknown }[]): AgentActivityDescriptor[] {
  const activities: AgentActivityDescriptor[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.parts)) continue;
    for (const part of message.parts) {
      const candidate = part as { type?: unknown; activity?: unknown };
      if (candidate?.type !== "activity") continue;
      const parsed = AgentActivityDescriptorSchema.safeParse(candidate.activity);
      if (parsed.success) activities.push(parsed.data);
    }
  }
  return activities;
}

@TenantInteractor()
export class SendAgentMessageInteractor extends AuthenticatedInteractor<SendAgentMessageData, SendAgentMessageResult> {
  constructor(
    private repo: Pick<
      AgentConversationRepo,
      | "admitAgentTurnOrThrow"
      | "claimAgentRunLease"
      | "createAgentConversationForRun"
      | "deleteUnusedAgentConversation"
      | "findAgentTurnRequestForAdmission"
      | "findConversation"
      | "findInteractiveConversation"
      | "normalizeExpiredAgentRunLease"
      | "recordAgentTurnExternalRun"
      | "releasePreProviderAdmissionOrThrowUnscoped"
    >,
    private usageService: AgentUsageService,
    private entitlements: EntitlementService,
    private backgroundTaskService: BackgroundTaskService,
    private recordTypes: Pick<DiscoverRecordTypesInteractor, "invoke">,
    private wikiCatalog: Pick<GetWikiCatalogInteractor, "invoke">,
    private userService?: Pick<UserService, "hasPermission">,
    private wikiCrawls?: {
      findLatestCrawl(): Promise<{ pendingHosts: string[] } | null>;
    },
    private chatFiles?: AgentChatFileService,
    private templateRules?: Pick<AgentTemplateRules, "brief">,
  ) {
    super();
  }

  private async resolveTurnFiles(
    contexts: readonly AgentContextAttachment[],
    conversationId: string | null,
  ): Validated<AgentTurnFile[]> {
    if (!contexts.some(isAgentFileContext)) return { ok: true, data: [] };
    if (!this.chatFiles) return failNotFound(CustomErrorCode.recordFileNotFound, ["contexts"]);
    return this.chatFiles.resolve(contexts, conversationId);
  }

  private async planTurnAttachments(
    files: readonly AgentTurnFile[],
    model: { modelId: string; maxContextTokens: number },
    baseContextBytes: number,
    currentText: string,
  ): Promise<AgentTurnAttachments> {
    if (!files.length || !this.chatFiles) return { plan: NO_AGENT_ATTACHMENTS, contextBytes: 0 };
    const roomBytes =
      agentContextTokensToBytes(model.maxContextTokens) - baseContextBytes - AGENT_ATTACHMENT_HEADROOM_BYTES;
    const excerpts = await this.chatFiles.excerpts(
      files.filter((file) => file.extractionStatus === "done").map((file) => file.id),
      AGENT_ATTACHED_TEXT_MAX_CHARS,
    );
    const plan = planAgentAttachments({ files, excerpts, modelId: model.modelId, roomBytes });
    const contextBytes = agentAttachmentContextBytes(currentText, plan);
    if (contextBytes > roomBytes + AGENT_ATTACHMENT_HEADROOM_BYTES)
      return { plan: NO_AGENT_ATTACHMENTS, contextBytes: 0 };
    return { plan, contextBytes };
  }

  private async bindTurnFiles(conversationId: string, fileIds: string[]) {
    if (!fileIds.length || !this.chatFiles) return;
    try {
      await this.chatFiles.bind(conversationId, fileIds);
    } catch (error) {
      ErrorReporter.captureException(error, { tags: { kind: "agent-chat-file-binding" } });
    }
  }

  private async wikiWebsiteSetupAvailable() {
    if (!this.userService || env.APP_MODE === "demo") return false;
    return this.userService.hasPermission(Resource.wiki, Action.create);
  }

  private async wikiTurnContext(mode: AgentInvocationMode, stored: string | null) {
    const snapshot = stored && rolePermits(this.user.role, Resource.wiki, Action.readAll) ? stored : null;
    try {
      const captured = snapshot ? null : await this.wikiCatalog.invoke({ page: 1 });
      if (captured && !captured.ok) return { ok: false as const, failure: captured };
      const wikiCatalog = captured ? serializeAgentWikiCatalog(captured.data) : snapshot;
      const wikiEmpty = captured
        ? captured.data.total === 0 && !captured.data.guide && !captured.data.procedures?.total
        : false;
      const wikiWebsiteSetup =
        mode === "interactive" &&
        (wikiEmpty || ((await this.wikiCrawls?.findLatestCrawl())?.pendingHosts.length ?? 0) > 0) &&
        (await this.wikiWebsiteSetupAvailable());
      return {
        ok: true as const,
        wikiCatalog,
        wikiWebsiteSetup,
        ...(captured && !wikiEmpty && wikiCatalog ? { wikiCatalogSnapshot: wikiCatalog } : {}),
      };
    } catch (error) {
      if (appErrorDetails(error)?.code !== AppErrorCode.permissionDenied) throw error;
      return { ok: true as const, wikiCatalog: null, wikiWebsiteSetup: false };
    }
  }

  private findTurnConversation(mode: AgentInvocationMode, conversationId: string, retryTurnRequestId?: string) {
    return mode === "routine"
      ? this.repo.findConversation(conversationId)
      : this.repo.findInteractiveConversation(conversationId, retryTurnRequestId);
  }

  private async schemaDigest() {
    try {
      const discovery = await this.recordTypes.invoke({ includeEmbedded: false, page: 1, pageSize: 25 });
      return discovery.ok ? renderAgentSchemaDigest(discovery.data) : null;
    } catch (error) {
      ErrorReporter.captureException(error);
      return null;
    }
  }

  private async templateRulesBrief(mode: AgentInvocationMode) {
    if (mode !== "interactive" || !this.templateRules) return null;
    try {
      return await this.templateRules.brief();
    } catch (error) {
      ErrorReporter.captureException(error);
      return null;
    }
  }

  @Write({
    input: SendAgentMessageSchema,
    precheck: (self, _data, ctx) => self.precheckEntitlement(ctx),
    tx: false,
  })
  async invoke(data: SendAgentMessageData): Validated<SendAgentMessageResult> {
    return this.invokeScoped(data, "interactive");
  }

  async invokeRoutine(
    data: SendAgentMessageData,
    origin: { untrustedOrigin?: boolean } = {},
  ): Validated<SendAgentMessageResult> {
    const denied = await this.entitlements.require("agentChat");
    if (denied) return denied;

    return this.invokeScoped(data, "routine", origin.untrustedOrigin === true);
  }

  private async invokeScoped(
    data: SendAgentMessageData,
    mode: AgentInvocationMode,
    untrustedOrigin = false,
  ): Validated<SendAgentMessageResult> {
    const user = this.user;
    const now = new Date();
    const model = resolveAgentModel();
    const prefetchedConversationId = data.retry ? undefined : data.conversationId;
    const [replay, prefetchedConversation] = await Promise.all([
      runInTransaction(async () => {
        await this.repo.normalizeExpiredAgentRunLease(now, model.modelId);
        return this.repo.findAgentTurnRequestForAdmission(data.clientRequestId, now, model.modelId);
      }),
      prefetchedConversationId ? this.findTurnConversation(mode, prefetchedConversationId, undefined) : null,
    ]);
    const pageRoute = data.pageContext?.route ?? null;
    const contexts: AgentContextAttachment[] = data.contexts ?? [];
    const contextsChanged =
      replay !== null &&
      !agentContextAttachmentsEqual(agentContextsFromMessageParts(replay.userMessageParts), contexts);
    const decision = contextsChanged
      ? ({ disposition: "conflict" } as const)
      : decideAgentTurnAdmission(replay?.snapshot ?? null, {
          clientRequestId: data.clientRequestId,
          conversationId: data.conversationId,
          text: data.text,
          pageRoute,
          retry: data.retry,
        });

    if (decision.disposition === "completed") {
      const assistantMessage = replay?.assistantMessage;
      const terminalCode = decision.turn.terminalCode;
      const safeParts = assistantMessage
        ? clientSafeAgentMessageParts(assistantMessage.parts, {
            sanitizeText: true,
            wikiBaseUrl: env.BASE_URL,
            workspaceSlug: user.company?.slug ?? null,
          })
        : [];
      if (!assistantMessage || !terminalCode || !hasRenderableAgentMessageParts(safeParts)) {
        return {
          ok: true as const,
          data: {
            disposition: "uncertain",
            clientRequestId: data.clientRequestId,
            conversationId: decision.turn.conversationId,
            userMessageId: decision.turn.userMessageId,
            retryAllowed: false,
          },
        };
      }

      return {
        ok: true as const,
        data: {
          disposition: "completedReplay",
          conversationId: decision.turn.conversationId,
          userMessageId: decision.turn.userMessageId,
          clientRequestId: data.clientRequestId,
          assistantMessage: {
            id: assistantMessage.id,
            parts: safeParts,
            createdAt: assistantMessage.createdAt,
          },
          terminalCode,
          stopReason: decision.turn.stopReason,
          affectedResources: decision.turn.affectedResources,
        },
      };
    }

    if (
      decision.disposition === "running" ||
      decision.disposition === "failed" ||
      decision.disposition === "uncertain"
    ) {
      return {
        ok: true as const,
        data: {
          disposition: decision.disposition,
          clientRequestId: data.clientRequestId,
          conversationId: decision.turn.conversationId,
          userMessageId: decision.turn.userMessageId,
          retryAllowed: decision.disposition === "failed",
        },
      };
    }

    if (decision.disposition === "conflict") {
      return {
        ok: true as const,
        data: {
          disposition: "conflict",
          clientRequestId: data.clientRequestId,
          retryAllowed: false,
        },
      };
    }

    if (mode === "routine" && decision.disposition === "retry")
      return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    if (mode === "routine" && !data.conversationId)
      return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    const requestedConversationId =
      decision.disposition === "retry" ? decision.turn.conversationId : data.conversationId;
    const conversation = prefetchedConversationId
      ? prefetchedConversation
      : requestedConversationId
        ? await this.findTurnConversation(
            mode,
            requestedConversationId,
            decision.disposition === "retry" ? decision.turn.id : undefined,
          )
        : null;
    if ((decision.disposition === "retry" || data.conversationId) && !conversation)
      return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    if (mode === "routine" && conversation?.origin !== AgentConversationOrigin.routine)
      return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    const turnFiles = await this.resolveTurnFiles(contexts, conversation?.id ?? null);
    if (!turnFiles.ok) return turnFiles;
    const admittedContexts = withStoredFileDetails(contexts, turnFiles.data);

    const surface: "routine" | "chat" = mode === "routine" ? "routine" : "chat";

    const storedModelKey = conversation?.modelKey ?? null;
    const retiredModelKey = storedModelKey !== null && !isAgentModelKey(storedModelKey);
    const requestedModelKey = retiredModelKey ? SHIPPED_AGENT_MODEL_KEY : (storedModelKey ?? data.modelKey ?? null);
    if (requestedModelKey !== null && !isAgentModelKey(requestedModelKey))
      return fail(CustomErrorCode.agentModelUnavailable, ["modelKey"]);
    const turnModel = resolveAgentModel(requestedModelKey, surface);
    const advancedTurnModel = env.AGENT_ADVANCED_CHAT_ENABLED
      ? resolveAdvancedAgentModel(requestedModelKey, surface)
      : null;
    const locale = data.locale ?? resolveUserLocale(user);
    const [wikiContext, schemaDigest, templateRules] = await Promise.all([
      this.wikiTurnContext(mode, conversation?.wikiCatalogSnapshot ?? null),
      this.schemaDigest(),
      this.templateRulesBrief(mode),
    ]);
    if (!wikiContext.ok) return wikiContext.failure;
    const { wikiCatalog, wikiWebsiteSetup } = wikiContext;
    const toolOptions = {
      locale,
      surface,
      wikiWebsiteSetup,
      webSearchEnabled: true,
    };

    const userName = memberName(user);
    const requestedToolsets = toolsetsForRequest({ text: data.text, pageRoute, contexts, surface });
    const turnToolDefinitions = agentToolDefinitionsForTurn(toolOptions);
    const initialContext = {
      systemPrompt: agentSystemPromptParts({
        userName,
        locale,
        timeZone: data.timeZone,
        surface,
        triggerEvent: routineTriggerEventOf(data.text),
        schemaDigest,
        templateRules,
        wikiWebsiteSetup,
        webSearchEnabled: true,
      }),
      currentText: data.text,
      contexts: admittedContexts,
      pageRoute,
      wikiCatalog,
    };
    const requiredContextBytes = agentAdmissionContextBytes({
      fullContextBytes: conservativeAgentInitialContextBytes({
        ...initialContext,
        toolDefinitions: agentToolDefinitionsForToolsets(turnToolDefinitions, [...requestedToolsets]),
      }),
      minimalContextBytes: conservativeAgentInitialContextBytes({
        ...initialContext,
        toolDefinitions: agentToolDefinitionsForToolsets(turnToolDefinitions, []),
        replayHistory: false,
      }),
      maxContextBytes: agentContextTokensToBytes(turnModel.maxContextTokens),
    });
    if (requiredContextBytes === null) throw new Error("The Assistant request context could not be measured safely.");
    const turnAttachments = await this.planTurnAttachments(
      turnFiles.data,
      turnModel,
      requiredContextBytes,
      `${agentPageContextPrefix(pageRoute)}${agentContextProviderPrefix(admittedContexts)}${data.text}`,
    );

    const creditCeilingMicrocents =
      mode === "routine" && conversation
        ? conversation.creditCeilingMicrocents === null
          ? null
          : agentMicrocentsFromStorage(conversation.creditCeilingMicrocents, "Routine run credit ceiling")
        : null;
    const runId = randomUUID();
    const reservationId = randomUUID();
    const conversationId = conversation?.id ?? randomUUID();
    const conversationIsNew = !conversation;
    const turnRequestId = decision.disposition === "retry" ? decision.turn.id : randomUUID();
    const userMessageId = decision.disposition === "retry" ? decision.turn.userMessageId : randomUUID();
    try {
      const claimed = await runInTransaction(async () => {
        const phaseOneAt = new Date();
        const creditAdmission = await this.usageService.prepareTurn(user.id, phaseOneAt, {
          model: turnModel,
          ...(advancedTurnModel ? { advancedModel: advancedTurnModel } : {}),
          requiredContextBytes: requiredContextBytes + turnAttachments.contextBytes,
          creditCeilingMicrocents,
          webSearchReserveMicrocents: agentWebSearchReserveMicrocents(agentWebSearchCallLimit(surface)),
        });
        const reservation = creditAdmission.reservation;
        if (!reservation) {
          return creditAdmission.summary.blockedReason === "credits_exhausted"
            ? failRateLimit(CustomErrorCode.agentLimitReached)
            : failUnavailable(CustomErrorCode.agentServiceUnavailable);
        }

        if (conversationIsNew) {
          await this.repo.createAgentConversationForRun({
            conversationId,
            title: data.text,
            modelKey: requestedModelKey,
            now: phaseOneAt,
          });
        }

        const lease = await this.repo.claimAgentRunLease({
          conversationId,
          runId,
          expiresAt: new Date(phaseOneAt.getTime() + AGENT_RUN_LEASE_MS),
          now: phaseOneAt,
        });
        if (lease !== "claimed") {
          if (conversationIsNew) return failConflict(CustomErrorCode.agentTurnAlreadyRunning);
          return { outcome: lease };
        }

        const admitted = await this.usageService.reserveUsage({
          reservationId,
          companyId: user.companyId,
          userId: user.id,
          reservation,
          ...(creditAdmission.creditState ? { creditState: creditAdmission.creditState } : {}),
        });
        if (!admitted) return { outcome: "notAdmitted" as const };

        const admission = await this.repo.admitAgentTurnOrThrow({
          conversationId,
          title: data.text,
          runId,
          reservationId,
          modelSpec: reservation.budget.modelSpec,
          servingProvider: reservation.budget.servingProvider,
          recentMessageLimit: AGENT_REPLAY_COUNT,
          claimedInTransaction: true,
          ...(mode === "routine" ? { routineRunId: data.clientRequestId } : {}),
          ...(wikiContext.wikiCatalogSnapshot !== undefined
            ? { wikiCatalogSnapshot: wikiContext.wikiCatalogSnapshot }
            : {}),
          turn:
            decision.disposition === "retry"
              ? {
                  kind: "retry",
                  turnRequestId,
                  priorRunId: decision.turn.runId,
                  priorAttemptCount: decision.turn.attemptCount,
                  userMessageId,
                }
              : {
                  kind: "create",
                  turnRequestId,
                  clientRequestId: data.clientRequestId,
                  text: data.text,
                  contexts: admittedContexts,
                  pageRoute,
                  userMessageId,
                },
        });
        return { outcome: "admitted" as const, reservation, admission };
      });
      if (isInteractorFailure(claimed)) return claimed;
      if (claimed.outcome === "notAdmitted") {
        await this.repo.releasePreProviderAdmissionOrThrowUnscoped({
          companyId: user.companyId,
          userId: user.id,
          runId,
          reservationId,
        });
        if (conversationIsNew) await this.repo.deleteUnusedAgentConversation(conversationId);
        return failUnavailable(CustomErrorCode.agentServiceUnavailable);
      }
      if (claimed.outcome !== "admitted") {
        return {
          ok: true as const,
          data: {
            disposition: claimed.outcome === "atUserLimit" && mode === "routine" ? "atCapacity" : "running",
            clientRequestId: data.clientRequestId,
            conversationId,
            retryAllowed: claimed.outcome === "atUserLimit" && mode === "routine",
          },
        };
      }

      const { reservation, admission } = claimed;
      const priorToolsets = toolsetsFromActivities(activitiesInMessages(admission.recentMessages));
      const earlierRequestToolsets = admission.recentMessages
        .filter((message) => message.role === "user")
        .flatMap((message) => [
          ...toolsetsForRequest({
            text: partsToText(message.parts),
            pageRoute: null,
            contexts: agentContextsFromMessageParts(message.parts),
            surface,
          }),
        ]);
      const toolsets = [...new Set([...requestedToolsets, ...priorToolsets, ...earlierRequestToolsets])];
      const pageContext = agentPageContextPrefix(pageRoute);
      const replayInputs = admission.recentMessages.map((message) => {
        const text = partsToText(message.parts);
        const current = message.id === userMessageId;
        const selectedContexts =
          message.role === "user" ? agentContextProviderPrefix(agentContextsFromMessageParts(message.parts)) : "";
        return {
          role: message.role as string,
          prefix: current ? `${pageContext}${selectedContexts}` : selectedContexts,
          text,
          budgeted: !current,
        };
      });
      const budgeted = budgetAgentReplayHistory(replayInputs);
      const { attachedText, nativeFiles } = turnAttachments.plan;
      const messages = replayInputs
        .map((message, index) => ({
          role: message.role,
          text: budgeted[index],
          ...(admission.recentMessages[index]?.id === userMessageId
            ? { ...(attachedText ? { attachedText } : {}), ...(nativeFiles.length ? { files: nativeFiles } : {}) }
            : {}),
        }))
        .filter((message) => message.text);
      const appBaseUrl =
        mode === "interactive"
          ? resolveRequestOrigin((await headers()).get("origin") ?? env.BASE_URL, env.AUTH_ALLOWED_HOSTS, env.BASE_URL)
          : env.BASE_URL;

      const externalRunId = await this.backgroundTaskService.dispatchTracked("agent-turn", {
        turnRequestId,
        conversationId: admission.conversationId,
        runId,
        companyId: user.companyId,
        userId: user.id,
        userName,
        locale,
        ...(data.timeZone ? { timeZone: data.timeZone } : {}),
        appBaseUrl,
        workspaceSlug: user.company?.slug ?? null,
        pageRoute,
        messages,
        turnBudget: reservation.budget,
        tenant: { userId: user.id, companyId: user.companyId },
        surface,
        ...(mode === "routine" && untrustedOrigin ? { untrustedOrigin: true } : {}),
        toolsets,
        requestToolsets: [...requestedToolsets],
        ...(schemaDigest ? { schemaDigest } : {}),
        ...(templateRules ? { templateRules } : {}),
        ...(wikiWebsiteSetup
          ? {
              wikiWebsiteSetup: {
                userHomepages: userWebsiteHomepages(
                  admission.recentMessages
                    .filter((message) => message.role === "user")
                    .map((message) => partsToText(message.parts)),
                ),
              },
            }
          : {}),
        wikiCatalog,
        webSearchEnabled: true,
      });
      await this.repo.recordAgentTurnExternalRun(turnRequestId, runId, externalRunId);
      await this.bindTurnFiles(admission.conversationId, fileIdsInMessages(admission.recentMessages));

      return {
        ok: true as const,
        data: {
          disposition: "run",
          externalRunId,
          companyId: user.companyId,
          userId: user.id,
          runId,
          turnRequestId,
          userMessageId: admission.userMessageId,
          clientRequestId: data.clientRequestId,
          userName,
          conversationId: admission.conversationId,
          locale,
          messages,
          turnBudget: reservation.budget,
          standardByUsage: reservation.standardByUsage === true,
        },
      };
    } catch (error) {
      try {
        await this.repo.releasePreProviderAdmissionOrThrowUnscoped({
          companyId: user.companyId,
          userId: user.id,
          runId,
          reservationId,
        });
        if (conversationIsNew) await this.repo.deleteUnusedAgentConversation(conversationId);
      } catch (cleanupError) {
        ErrorReporter.captureException(cleanupError, {
          tags: { kind: "agent-admission-cleanup-failure" },
        });
      }
      throw error;
    }
  }

  private async precheckEntitlement(ctx: z.RefinementCtx) {
    const denied = await this.entitlements.require("agentChat");
    if (!denied) return;

    ctx.addIssue({
      code: "custom",
      message: denied.error.issues[0]?.message ?? "The Assistant is unavailable.",
    });
  }
}
