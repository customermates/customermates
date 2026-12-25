import { randomUUID } from "node:crypto";

import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { AutomationDateCandidateReader } from "./automation-ports";
import type { AutomationRuleRepo, StaleAutomationRuleRun, StoredAutomationRule } from "./automation-rule.repo";
import type { DiscardAutomationRuleRunInteractor } from "./discard-automation-rule-run.interactor";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { captureException } from "@/core/observability/server";
import { MINUTE_MS } from "@/core/utils/date";

import { dateReachedCandidateWindow } from "./automation-date";
import { dueDateOccurrences } from "./automation-occurrence";
import { AUTOMATION_DATE_LOOKBACK_DAYS, AutomationTriggerSchema } from "./automation-rule.schema";
import { nextScheduleFireAt, scheduleOccurrenceKey, scheduleOccurrenceMissed } from "./automation-schedule";
import { AUTOMATION_RUN_STALE_MS, storedRunEffects } from "./automation-run";

const RULE_PAGE = 500;
const CANDIDATE_PAGE = 2000;
const STALE_COMPANY_LIMIT = 50;
const STALE_RUNS_PER_COMPANY = 20;
const STALE_QUEUED_MS = 2 * MINUTE_MS;

export const AUTOMATION_DATE_ADMISSION_BUDGET_MS = 150 * 1000;
export const AUTOMATION_RUN_GIVE_UP_MS = 30 * MINUTE_MS;
export const AUTOMATION_RUN_ABANDONED_ERROR = "runAbandoned";

type SweepFailure = { companyId: string; ruleId?: string; runId?: string };

type SweepResult = {
  automationRulesAdmitted: number;
  automationRunsRedispatched: number;
  automationRunsAbandoned: number;
};

export type SweepPacing = { budgetMs: number; elapsed: () => number; startAfter: () => string };

@SystemInteractor
export class SweepAutomationRulesInteractor {
  constructor(
    private readonly repo: AutomationRuleRepo,
    private readonly candidates: AutomationDateCandidateReader,
    private readonly background: Pick<BackgroundTaskService, "dispatch">,
    private readonly discard: Pick<DiscardAutomationRuleRunInteractor, "invoke">,
    private readonly pages = { rules: RULE_PAGE, candidates: CANDIDATE_PAGE },
    private readonly report: (error: unknown, failure: SweepFailure) => void = (error, failure) =>
      captureException(error, { tags: { kind: "automation-rule-sweep", ...failure } }),
    private readonly pacing: SweepPacing = {
      budgetMs: AUTOMATION_DATE_ADMISSION_BUDGET_MS,
      elapsed: Date.now,
      startAfter: randomUUID,
    },
  ) {}

  async invoke(now = new Date(), datesFrom: Date | null = null): Promise<SweepResult> {
    const scheduled = await this.admitScheduledRules(now);
    const admitted = await this.admitDateRules(now, datesFrom);
    const stale = await this.recoverStale(now);
    return {
      automationRulesAdmitted: scheduled + admitted,
      automationRunsRedispatched: stale.redispatched,
      automationRunsAbandoned: stale.abandoned,
    };
  }

  private async admitScheduledRules(now: Date): Promise<number> {
    let admitted = 0;
    let afterId: string | undefined;
    for (;;) {
      const rules = await this.repo.findDueScheduleRulesUnscoped({ now, afterId, limit: this.pages.rules });
      for (const rule of rules) {
        try {
          admitted += await this.admitScheduledRule(rule, now);
        } catch (error) {
          this.report(error, { companyId: rule.companyId, ruleId: rule.id });
        }
      }
      if (rules.length < this.pages.rules) return admitted;
      afterId = rules.at(-1)?.id;
    }
  }

  private async admitScheduledRule(rule: StoredAutomationRule, now: Date): Promise<number> {
    const fireAt = rule.nextFireAt;
    if (!fireAt) return 0;
    const trigger = AutomationTriggerSchema.safeParse(rule.trigger);
    const next = trigger.success && trigger.data.kind === "schedule" ? nextScheduleFireAt(trigger.data, now) : null;
    let runId: string | null = null;
    if (rule.ownerUserId && next !== null && !scheduleOccurrenceMissed(fireAt, now)) {
      runId = await this.repo.admitRunUnscoped({
        companyId: rule.companyId,
        ruleId: rule.id,
        occurrenceKey: scheduleOccurrenceKey(fireAt),
        triggerKind: rule.triggerKind,
        typeId: null,
        recordId: null,
        payload: { chain: [], fireAt: fireAt.toISOString() },
        depth: 0,
        scheduledFor: fireAt,
      });
    }
    await this.repo.advanceScheduleUnscoped({ companyId: rule.companyId, ruleId: rule.id, from: fireAt, to: next });
    if (!runId || !rule.ownerUserId) return 0;
    await this.background.dispatch("run-automation-rule", {
      runId,
      companyId: rule.companyId,
      ownerUserId: rule.ownerUserId,
    });
    return 1;
  }

  private async admitDateRules(now: Date, datesFrom: Date | null): Promise<number> {
    const deadline = this.pacing.elapsed() + this.pacing.budgetMs;
    const start = this.pacing.startAfter();
    const laps: Array<{ afterId?: string; untilId?: string }> = [{ afterId: start }, { untilId: start }];
    let admitted = 0;
    for (const lap of laps) {
      let afterId = lap.afterId;
      for (;;) {
        const rules = await this.repo.findDateRulesUnscoped({ afterId, limit: this.pages.rules });
        for (const rule of rules) {
          if (lap.untilId !== undefined && rule.id > lap.untilId) return admitted;
          if (this.pacing.elapsed() >= deadline) return admitted;
          try {
            admitted += await this.admitDateRule(rule, now, deadline, datesFrom);
          } catch (error) {
            this.report(error, { companyId: rule.companyId, ruleId: rule.id });
          }
        }
        if (rules.length < this.pages.rules) break;
        afterId = rules.at(-1)?.id;
      }
    }
    return admitted;
  }

  private async admitDateRule(
    rule: StoredAutomationRule,
    now: Date,
    deadline: number,
    datesFrom: Date | null,
  ): Promise<number> {
    const trigger = AutomationTriggerSchema.safeParse(rule.trigger);
    if (!rule.ownerUserId || !trigger.success || trigger.data.kind !== "dateReached") return 0;
    const dateTrigger = trigger.data;
    const window = dateReachedCandidateWindow(dateTrigger, now, AUTOMATION_DATE_LOOKBACK_DAYS);
    let admitted = 0;
    let afterRecordId: string | undefined;
    for (;;) {
      const candidates = await this.candidates.readable({
        companyId: rule.companyId,
        userId: rule.ownerUserId,
        typeId: dateTrigger.typeId,
        fieldId: dateTrigger.fieldId,
        from: window.from,
        to: window.to,
        afterRecordId,
        limit: this.pages.candidates,
      });
      const due = dueDateOccurrences(dateTrigger, candidates, now).filter(
        ({ fireAt }) => !datesFrom || rule.createdAt >= datesFrom || !scheduleOccurrenceMissed(fireAt, datesFrom),
      );
      const existing = await this.repo.findOccurrencesCompanyWide(
        rule.companyId,
        rule.id,
        due.map((item) => item.key),
      );
      for (const item of due) {
        if (existing.has(item.key)) continue;
        const runId = await this.repo.admitRunUnscoped({
          companyId: rule.companyId,
          ruleId: rule.id,
          occurrenceKey: item.key,
          triggerKind: rule.triggerKind,
          typeId: dateTrigger.typeId,
          recordId: item.recordId,
          payload: {
            chain: [],
            fireAt: item.fireAt.toISOString(),
            fieldId: dateTrigger.fieldId,
            fieldValue: item.fieldValue,
          },
          depth: 0,
          scheduledFor: item.fireAt,
        });
        if (!runId) continue;
        admitted += 1;
        await this.background.dispatch("run-automation-rule", {
          runId,
          companyId: rule.companyId,
          ownerUserId: rule.ownerUserId,
        });
      }
      if (candidates.length < this.pages.candidates || this.pacing.elapsed() >= deadline) return admitted;
      afterRecordId = candidates.at(-1)?.recordId;
    }
  }

  private async recoverStale(now: Date): Promise<{ redispatched: number; abandoned: number }> {
    const stale = await this.repo.findStaleRunsUnscoped(
      new Date(now.getTime() - STALE_QUEUED_MS),
      new Date(now.getTime() - AUTOMATION_RUN_STALE_MS),
      { companies: STALE_COMPANY_LIMIT, perCompany: STALE_RUNS_PER_COMPANY },
    );
    let redispatched = 0;
    let abandoned = 0;
    for (const run of stale) {
      try {
        const outcome = await this.recoverRun(run, now);
        if (outcome === "redispatched") redispatched += 1;
        if (outcome === "abandoned") abandoned += 1;
      } catch (error) {
        this.report(error, { companyId: run.companyId, runId: run.id });
      }
    }
    return { redispatched, abandoned };
  }

  private async recoverRun(run: StaleAutomationRuleRun, now: Date): Promise<"redispatched" | "abandoned" | "left"> {
    const found = await this.repo.findRunUnscoped(run.companyId, run.id);
    if (!found) return "left";
    if (now.getTime() - run.createdAt.getTime() > AUTOMATION_RUN_GIVE_UP_MS) {
      const staleBefore = new Date(now.getTime() - AUTOMATION_RUN_STALE_MS);
      if (!(await this.repo.claimRunUnscoped(run.id, run.companyId, now, staleBefore))) return "left";
      const claimed = (await this.repo.findRunUnscoped(run.companyId, run.id)) ?? found;
      await this.repo.settleRunUnscoped({
        runId: run.id,
        companyId: run.companyId,
        ruleId: found.run.ruleId,
        status: "failed",
        outcome: { effects: storedRunEffects(claimed.run.outcome) ?? [] },
        error: AUTOMATION_RUN_ABANDONED_ERROR,
        now,
      });
      return "abandoned";
    }
    const ownerUserId = found.rule?.ownerUserId;
    if (!ownerUserId) {
      await this.discard.invoke({ runId: run.id, companyId: run.companyId, reason: "ownerMissing" });
      return "left";
    }
    await this.background.dispatch("run-automation-rule", { runId: run.id, companyId: run.companyId, ownerUserId });
    return "redispatched";
  }
}
