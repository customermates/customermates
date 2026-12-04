import type { AutomationRuleRepo } from "@/features/automation-rules/automation-rule.repo";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { AgentJobMessageRef } from "./agent-job-prompt";

import { z } from "zod";

import { MESSAGE_RULE_EVENTS } from "@/features/automation-rules/automation-event";
import { AutomationTriggerSchema } from "@/features/automation-rules/automation-rule.schema";
import { EXTERNAL_TRIGGER_EVENTS } from "@/features/event/external-trigger-events";
import { isOutsideRecordWrite, isUntrustedAgentRecordWrite } from "@/features/records/record-event-cause";

const LINKED_RECORD_LIMIT = 5;
const RULE_HOP_LIMIT = 5;
const RULE_EFFECT_CAUSE = /^rule:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?::|$)/;

const RunPayloadSchema = z.looseObject({ eventId: z.string().min(1) });
const MessageEventSchema = z.looseObject({ threadId: z.uuid() });
const DateRunPayloadSchema = z.looseObject({ fieldId: z.uuid() });

type TriggerEvent = {
  kind: string;
  subjectId: string | null;
  payload: unknown;
  via?: unknown;
  causeId?: string | null;
};

export type AgentJobTriggerEvents = {
  findUnscoped(companyId: string, eventId: string): Promise<TriggerEvent | null>;
  findLatestRecordWritesUnscoped(companyId: string, ref: RecordRef, fieldId: string): Promise<TriggerEvent[]>;
};

type FoundRun = NonNullable<Awaited<ReturnType<AutomationRuleRepo["findRunUnscoped"]>>>;

export type AgentJobThreadRecords = {
  canAccessThread(threadId: string): Promise<boolean>;
  listLinks(threadId: string, take: number): Promise<RecordRef[]>;
};

export type AgentJobTrigger = { outside: boolean; message: AgentJobMessageRef | null };

export type AgentJobTriggerSource = {
  triggerOf(args: { companyId: string; runId: string }): Promise<AgentJobTrigger>;
};

function isMessageEvent(event: TriggerEvent): boolean {
  return (MESSAGE_RULE_EVENTS as readonly string[]).includes(event.kind);
}

function cameFromOutside(event: TriggerEvent): boolean {
  return (
    isMessageEvent(event) ||
    (EXTERNAL_TRIGGER_EVENTS as readonly string[]).includes(event.kind) ||
    isOutsideRecordWrite(event.via) ||
    isUntrustedAgentRecordWrite(event.payload)
  );
}

export class AutomationRunTriggerSource implements AgentJobTriggerSource {
  constructor(
    private readonly runs: Pick<AutomationRuleRepo, "findRunUnscoped">,
    private readonly events: AgentJobTriggerEvents,
    private readonly threads: AgentJobThreadRecords,
  ) {}

  async triggerOf(args: { companyId: string; runId: string }): Promise<AgentJobTrigger> {
    const found = await this.runs.findRunUnscoped(args.companyId, args.runId);
    const event = await this.eventOfRun(args.companyId, found);
    return {
      outside: await this.runStartedOutside(args.companyId, found, event, 0),
      message: event ? await this.messageOf(event) : null,
    };
  }

  eventStartedOutside(companyId: string, event: TriggerEvent): Promise<boolean> {
    return this.startedOutside(companyId, event, 0);
  }

  private async runStartedOutside(
    companyId: string,
    found: FoundRun | null,
    event: TriggerEvent | null,
    hops: number,
  ): Promise<boolean> {
    if (event) return this.startedOutside(companyId, event, hops);
    if (!found) return false;
    for (const write of await this.dateWritesOf(companyId, found))
      if (await this.startedOutside(companyId, write, hops)) return true;
    return false;
  }

  private async eventOfRun(companyId: string, found: FoundRun | null): Promise<TriggerEvent | null> {
    const run = RunPayloadSchema.safeParse(found?.run.payload);
    return run.success ? this.events.findUnscoped(companyId, run.data.eventId) : null;
  }

  private async dateWritesOf(companyId: string, { run, rule }: FoundRun): Promise<TriggerEvent[]> {
    if (run.triggerKind !== "dateReached" || !run.typeId || !run.recordId) return [];
    const admitted = DateRunPayloadSchema.safeParse(run.payload);
    const trigger = AutomationTriggerSchema.safeParse(rule?.trigger);
    const fieldId = admitted.success
      ? admitted.data.fieldId
      : trigger.success && trigger.data.kind === "dateReached"
        ? trigger.data.fieldId
        : null;
    if (!fieldId) return [];
    const ref = { typeId: run.typeId, recordId: run.recordId };
    return this.events.findLatestRecordWritesUnscoped(companyId, ref, fieldId);
  }

  private async startedOutside(companyId: string, event: TriggerEvent, hops: number): Promise<boolean> {
    if (cameFromOutside(event)) return true;
    const writingRun = RULE_EFFECT_CAUSE.exec(event.causeId ?? "")?.[1];
    if (!writingRun || hops >= RULE_HOP_LIMIT) return false;
    const found = await this.runs.findRunUnscoped(companyId, writingRun);
    return this.runStartedOutside(companyId, found, await this.eventOfRun(companyId, found), hops + 1);
  }

  private async messageOf(event: TriggerEvent): Promise<AgentJobMessageRef | null> {
    if (!isMessageEvent(event)) return null;
    const message = MessageEventSchema.safeParse(event.payload);
    if (!message.success) return null;
    const { threadId } = message.data;
    return {
      threadId,
      messageId: event.subjectId,
      channel: event.kind === "messaging.email.received" ? "email" : "chat",
      records: (await this.threads.canAccessThread(threadId))
        ? await this.threads.listLinks(threadId, LINKED_RECORD_LIMIT)
        : [],
    };
  }
}
