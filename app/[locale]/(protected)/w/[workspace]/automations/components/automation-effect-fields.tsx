"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

import type { AgentRuntimeAvailability } from "@/features/automation-rules/agent-runtime-availability";
import type { AgentRuntimeKind } from "@/features/automation-rules/automation-rule.schema";
import type { AutomationBuilderModel } from "./automation-builder-model";
import type { DraftEffect, DraftTrigger, DraftUnavailableKind } from "./automation-draft";
import type { WebhookOption } from "./automation-webhook-options";

import { fieldErrorId } from "@/components/forms/field-ids";
import { FormFieldError } from "@/components/forms/form-field-error";

import { draftHasRecord, fieldTakesValue, listOf, pickableWebhooks } from "./automation-draft";
import { AutomationAgentFields } from "./automation-agent-fields";
import { Choose, Labeled, UnavailableNote } from "./automation-builder-fields";
import { effectKindOf, effectLabel } from "./automation-canvas-steps";
import { CreateRecordEditor, NotifyEditor, SetFieldEditor } from "./automation-effect-editors";

type Props = {
  effect: DraftEffect;
  trigger: DraftTrigger;
  model: AutomationBuilderModel;
  runtimes: AgentRuntimeAvailability;
  webhooks: WebhookOption[] | null;
  flagged: boolean;
  unavailable?: DraftUnavailableKind;
  ownRule?: boolean;
  canSetUpRuntime?: (runtime: AgentRuntimeKind) => boolean;
  onChange: (effect: DraftEffect) => void;
};

export function AutomationEffectFields({
  effect,
  trigger,
  model,
  runtimes,
  webhooks,
  flagged,
  unavailable,
  ownRule = true,
  canSetUpRuntime,
  onChange,
}: Props) {
  const t = useTranslations();
  const errorId = fieldErrorId(useId());
  const hasRecord = draftHasRecord(trigger);
  const triggerList = listOf(model, trigger.typeId);
  const promptNamesError = effect.kind === "agent" && flagged;

  return (
    <div
      aria-describedby={(flagged || unavailable) && !promptNamesError ? errorId : undefined}
      aria-label={effectLabel(effectKindOf(effect), t)}
      className="flex flex-col gap-3"
      role="group"
    >
      <UnavailableNote id={errorId} what={unavailable} />

      {effect.kind === "kept" && (
        <p className="text-sm text-muted-foreground" data-automation-kept="effect">
          {t("AutomationRules.builder.keptEffect", { kind: t(`AutomationRules.effect.${effect.effect.kind}`) })}
        </p>
      )}

      {effect.kind === "notify" && <NotifyEditor effect={effect} hasRecord={hasRecord} onChange={onChange} />}

      {effect.kind === "createRecord" && (
        <CreateRecordEditor effect={effect} model={model} trigger={trigger} onChange={onChange} />
      )}

      {effect.kind === "setField" && (
        <SetFieldEditor
          effect={effect}
          fields={(triggerList?.fields ?? []).filter((field) => field.writable && fieldTakesValue(field))}
          model={model}
          triggerTypeId={trigger.typeId}
          onChange={onChange}
        />
      )}

      {effect.kind === "callWebhook" &&
        (webhooks === null ? (
          <p className="text-sm text-muted-foreground" data-automation-webhook-restricted="">
            {t("Automations.builder.webhookRestricted")}
          </p>
        ) : (
          <>
            <Labeled label={t("Automations.builder.webhook")}>
              <Choose
                items={pickableWebhooks(webhooks, effect.webhookId)}
                label={t("Automations.builder.webhook")}
                placeholder={t("AutomationRules.builder.choose")}
                value={effect.webhookId}
                onChange={(webhookId) => onChange({ ...effect, webhookId })}
              />
            </Labeled>

            {pickableWebhooks(webhooks, effect.webhookId).length === 0 && (
              <p className="text-xs text-muted-foreground" data-automation-webhook-none="">
                {t("Automations.builder.webhookNoneSubscribed")}
              </p>
            )}
          </>
        ))}

      {effect.kind === "agent" && (
        <AutomationAgentFields
          canOpenSettings={canSetUpRuntime?.(effect.runtime)}
          effect={effect}
          errorId={promptNamesError ? errorId : undefined}
          ownRule={ownRule}
          runtimes={runtimes}
          onChange={onChange}
        />
      )}

      {flagged && !unavailable && (
        <FormFieldError id={errorId}>{t("AutomationRules.builder.fixEffect")}</FormFieldError>
      )}
    </div>
  );
}
