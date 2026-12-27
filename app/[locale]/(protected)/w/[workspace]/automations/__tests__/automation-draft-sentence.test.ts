import type { useTranslations } from "next-intl";
import type { RoutineDto } from "@/ee/routines/routine.schema";
import type { AutomationBuilderField, AutomationBuilderModel } from "../components/automation-builder-model";

import { describe, expect, it } from "vitest";

import { browserTimeZone, sameTimeZone, timeZoneLabel } from "@/core/utils/time-zone";

import { blankCondition, emptyDraft } from "../components/automation-draft";
import {
  conditionSentence,
  effectSentence,
  routineSentence,
  scheduleSentence,
  triggerSentence,
} from "../components/automation-draft-sentence";

const DEALS = "11111111-1111-4111-8111-111111111111";
const DONE = "22222222-2222-4222-8222-111111111111";
const STAGE = "22222222-2222-4222-8222-222222222222";

function field(id: string, label: string, valueType: string, options: AutomationBuilderField["options"] = []) {
  return { id, label, valueType, writable: true, multiple: false, currency: null, options };
}

const MODEL: AutomationBuilderModel = {
  lists: [
    {
      id: DEALS,
      label: "Deals",
      primaryFieldId: null,
      unsupportedFieldIds: [],
      fields: [field(DONE, "Done", "boolean"), field(STAGE, "Stage", "select", [{ id: "won", label: "Won" }])],
    },
  ],
  relationships: [],
};

const TEXTS: Record<string, string> = {
  "AutomationRules.builder.boolean.true": "Yes",
  "AutomationRules.builder.boolean.false": "No",
  "AutomationRules.operator.equals": "is",
  "AutomationRules.operator.notEquals": "is not",
};

const t = ((key: string, values?: { condition?: string }) =>
  values?.condition === undefined ? (TEXTS[key] ?? key) : `if ${values.condition}`) as unknown as ReturnType<
  typeof useTranslations
>;

const TRIGGER = emptyDraft(MODEL, { typeId: DEALS, timezone: "UTC" }).trigger;

describe("the sentence of a condition card", () => {
  it("says Yes and No for a yes/no field instead of true and false", () => {
    expect(conditionSentence({ ...blankCondition(DONE, "equals"), value: "true" }, TRIGGER, MODEL, t)).toBe(
      "if Done is Yes",
    );
    expect(conditionSentence({ ...blankCondition(DONE, "notEquals"), value: "false" }, TRIGGER, MODEL, t)).toBe(
      "if Done is not No",
    );
  });

  it("says the same for a yes/no condition that was set outside the builder", () => {
    const kept = { fieldId: DONE, operator: "equals" as const, value: { kind: "boolean" as const, value: true } };

    expect(conditionSentence({ ...blankCondition(DONE, "equals"), kept }, TRIGGER, MODEL, t)).toBe("if Done is Yes");
  });

  it("still names the option of a choice and leaves an unfinished yes/no value empty", () => {
    expect(conditionSentence({ ...blankCondition(STAGE, "equals"), value: "won" }, TRIGGER, MODEL, t)).toBe(
      "if Stage is Won",
    );
    expect(conditionSentence(blankCondition(DONE, "equals"), TRIGGER, MODEL, t)).toBe("if Done is");
  });
});

const keyed = ((key: string, values?: Record<string, string>) =>
  values ? `${key}:${Object.values(values).join("|")}` : key) as unknown as ReturnType<typeof useTranslations>;

describe("the sentence of a trigger", () => {
  const formatTime = (date: Date) => `${date.getHours()}:00`;

  it("says what starts a rule that the builder only keeps", () => {
    const kept = { kind: "formSubmitted" as const, typeId: DEALS, sourceId: "77777777-7777-4777-8777-777777777777" };

    expect(triggerSentence({ ...TRIGGER, kind: "other", kept }, MODEL, keyed, formatTime)).toBe(
      "AutomationRules.summary.formSubmitted",
    );
    expect(triggerSentence({ ...TRIGGER, kind: "other", kept: null }, MODEL, keyed, formatTime)).toBe(
      "Automations.sentence.otherTrigger",
    );
  });

  it("names the time zone of a schedule only where it is another one than the reader's", () => {
    const here = browserTimeZone();
    const elsewhere = sameTimeZone(here, "America/New_York") ? "Asia/Tokyo" : "America/New_York";
    const daily = { cronExpression: "0 9 * * *" };
    const everyDay = "RoutineSchedule.daily:9:00";

    expect(scheduleSentence({ ...daily, timezone: here }, keyed, formatTime)).toBe(everyDay);
    expect(scheduleSentence({ ...daily, timezone: elsewhere }, keyed, formatTime)).toBe(
      `AutomationRules.summary.schedule:${everyDay}|${timeZoneLabel(elsewhere)}`,
    );
    expect(scheduleSentence({ cronExpression: "*/15 * * * *", timezone: elsewhere }, keyed, formatTime)).toBe(
      "RoutineSchedulePreset.every15Minutes",
    );
    const placeKeptBeforeHydration = "\u2007".repeat(7);
    expect(scheduleSentence({ ...daily, timezone: elsewhere }, keyed, () => placeKeptBeforeHydration)).toBe(
      `RoutineSchedule.daily:${placeKeptBeforeHydration}`,
    );
  });

  it("says the same for a rule and for a scheduled run of Mate", () => {
    const elsewhere = sameTimeZone(browserTimeZone(), "America/New_York") ? "Asia/Tokyo" : "America/New_York";
    const schedule = { cronExpression: "0 9 * * *", timezone: elsewhere };
    const rule = triggerSentence({ ...TRIGGER, ...schedule, kind: "schedule" }, MODEL, keyed, formatTime);
    const routine = { ...schedule, triggerKind: "schedule", prompt: "sum up the week" } as unknown as RoutineDto;

    expect(rule).toBe(scheduleSentence(schedule, keyed, formatTime));
    expect(routineSentence(routine, keyed, formatTime)).toBe(
      `Automations.sentence.routineSchedule:${rule}|sum up the week`,
    );
  });
});

describe("the sentence of a step kept as it is", () => {
  it("names what the step does instead of saying it is kept", () => {
    const setStage = {
      kind: "kept" as const,
      effect: {
        kind: "setField" as const,
        fields: [{ fieldId: STAGE, value: { kind: "select" as const, value: "won" } }],
      },
    };
    expect(effectSentence(setStage, MODEL, TRIGGER, keyed)).toBe("Automations.sentence.effect.setField:Stage");

    const notifyMembers = {
      kind: "kept" as const,
      effect: {
        kind: "notify" as const,
        recipients: { ruleOwner: false, assignees: false, userIds: ["33333333-3333-4333-8333-333333333333"] },
        notificationKind: "ruleAlert" as const,
        title: "Check {{record.name}}",
      },
    };
    expect(effectSentence(notifyMembers, MODEL, TRIGGER, keyed)).toBe("Automations.sentence.effect.notifyMembers");
  });
});
