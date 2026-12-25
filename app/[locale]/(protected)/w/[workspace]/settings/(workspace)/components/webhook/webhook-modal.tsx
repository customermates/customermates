"use client";

import { useEffect } from "react";
import { runUserAction } from "@/core/errors/report-application-error";
import { RecordTriggerFields } from "@/components/records/record-trigger-fields";
import { FormAutocompleteAvatar } from "@/components/forms/form-autocomplete-avatar";
import { Button } from "@/components/ui/button";
import { getActiveUsersAction } from "../../actions";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";

import { AppModal } from "@/components/modal/app-modal";
import { AppModalHeading } from "@/components/modal/app-modal-heading";
import { Alert } from "@/components/shared/alert";
import { RetryNotice } from "@/components/shared/retry-notice";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppForm } from "@/components/forms/form-context";
import { FormInput } from "@/components/forms/form-input";
import { PasswordInput } from "@/components/forms/password-input";
import { FormTextarea } from "@/components/forms/form-textarea";
import { FormCheckbox } from "@/components/forms/form-checkbox";
import { FormAutocomplete } from "@/components/forms/form-autocomplete";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { useRootStore } from "@/core/stores/root-store.provider";
import { AppChip } from "@/components/chip/app-chip";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { Action } from "@/generated/prisma";
import { eventLabel } from "@/features/event/event-label";
import { actionData } from "@/core/utils/action-data";

const HEADERS_PLACEHOLDER = "Authorization: Bearer your-token";
const BODY_TEMPLATE_PLACEHOLDER = '{"text": "{{event}} ({{id}})"}';

export const WebhookModal = observer(() => {
  const t = useTranslations();
  const { webhookModalStore, userStore } = useRootStore();
  const { form, savedState, isDisabled } = webhookModalStore;
  const { showDeleteConfirmation } = useDeleteConfirmation();
  const title = savedState.url || t("WebhookModal.newTitle");
  const pausedReasons = {
    triggerFieldDeleted: t("WebhookModal.pausedTriggerFieldDeleted"),
    ownerInactive: t("WebhookModal.pausedOwnerInactive"),
    ownerAccessLost: t("WebhookModal.pausedOwnerAccessLost"),
  } as const;
  const pausedNextSteps = {
    askAdmin: t("WebhookModal.pausedAskAdmin"),
    chooseTrigger: t("WebhookModal.pausedChooseTrigger"),
    takeOver: t("WebhookModal.pausedTakeOver"),
  } as const;
  const { pausedNextStep } = webhookModalStore;
  const pausedMessage =
    form?.pausedReason && pausedNextStep
      ? `${pausedReasons[form.pausedReason]} ${pausedNextSteps[pausedNextStep]}`
      : null;
  useEffect(() => {
    if (!webhookModalStore.isOpen) return;
    void webhookModalStore.loadRecordModel().catch(() => undefined);
    void webhookModalStore.loadEventOptions().catch(() => undefined);
    return webhookModalStore.cancelModelLoad;
  }, [webhookModalStore, webhookModalStore.isOpen]);

  return (
    <AppModal
      titleInContent
      actions={
        form?.id && webhookModalStore.ownsRecordAccess && webhookModalStore.allows(Action.delete)
          ? [
              {
                id: "delete-webhook",
                anchorId: "webhook-modal-delete",
                label: t("Common.actions.delete"),
                icon: Trash2,
                variant: "destructive",
                disabled: isDisabled,
                onClick: () => showDeleteConfirmation(() => webhookModalStore.delete()),
              },
            ]
          : []
      }
      store={webhookModalStore}
      title={title}
    >
      <AppForm store={webhookModalStore}>
        <AppCard className="relative">
          <AppModalHeading kind={form.id && t("WebhookModal.title")} title={title} />

          <AppCardBody className="pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
            {pausedMessage && <Alert data-webhook-paused="" description={pausedMessage} variant="warning" />}

            <p className="text-subdued text-xs">{t("WebhookModal.ownerHelp")}</p>

            <div className="space-y-1.5">
              <FormInput required id="url" inputId="webhook-modal-url" type="url" />

              <p className="text-subdued text-xs">{t("WebhookModal.urlDescription")}</p>
            </div>

            <FormTextarea id="description" inputId="webhook-modal-description" />

            <FormAutocomplete
              required
              id="events"
              inputId="webhook-modal-events"
              items={webhookModalStore.eventItems}
              renderValue={(items) => items.map((item) => <AppChip key={item.key}>{eventLabel(t, item.key)}</AppChip>)}
              selectionMode="multiple"
            >
              {(item) => <span>{eventLabel(t, item.key)}</span>}
            </FormAutocomplete>

            {webhookModalStore.eventsLoadFailed && (
              <RetryNotice
                message={t("WebhookModal.eventsLoadFailed")}
                onRetry={() => runUserAction(webhookModalStore.loadEventOptions)}
              />
            )}

            {webhookModalStore.usesRecordTrigger && (
              <div className="space-y-4">
                {webhookModalStore.modelLoading && <p role="status">{t("Loading.text")}</p>}

                {webhookModalStore.modelLoadFailed && (
                  <RetryNotice
                    message={t("RecordWidgets.schemaLoadFailed")}
                    onRetry={() => runUserAction(webhookModalStore.loadRecordModel)}
                  />
                )}

                {webhookModalStore.recordModel && (
                  <Button
                    disabled={webhookModalStore.modelLoading}
                    size="sm"
                    variant="ghost"
                    onClick={() => runUserAction(() => webhookModalStore.loadRecordModel())}
                  >
                    {t("Common.actions.refresh")}
                  </Button>
                )}

                {form.recordSources?.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {form.recordSources.map((source, index) => (
                      <AppChip key={`${source.query.typeId}:${index}`}>
                        {webhookModalStore.recordModel?.types.find((type) => type.id === source.query.typeId)
                          ?.pluralLabel ?? t("RecordModel.records")}

                        {" · "}

                        {source.events.map((event) => eventLabel(t, event)).join(", ")}
                      </AppChip>
                    ))}
                  </div>
                ) : (
                  <RecordTriggerFields allowAllTypes store={webhookModalStore} />
                )}

                <FormAutocompleteAvatar
                  getItems={(params) => actionData(getActiveUsersAction(params))}
                  id="recordOwnerUserId"
                  items={userStore.user ? [userStore.user] : []}
                  label={t("WebhookModal.recordOwner")}
                  placeholder={t("WebhookModal.currentUser")}
                  readOnly={!userStore.user?.role?.isSystemRole}
                />

                <p className="text-subdued text-xs">{t("WebhookModal.recordOwnerHelp")}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <PasswordInput
                id="secret"
                inputId="webhook-modal-secret"
                showPassword={webhookModalStore.showSecret}
                onToggleVisibility={webhookModalStore.toggleShowSecret}
              />

              <p className="text-subdued text-xs">{t("WebhookModal.secretDescription")}</p>
            </div>

            <div className="space-y-1.5">
              <FormTextarea id="headers" inputId="webhook-modal-headers" placeholder={HEADERS_PLACEHOLDER} rows={3} />

              <p className="text-subdued text-xs">{t("WebhookModal.headersDescription")}</p>
            </div>

            <div className="space-y-1.5">
              <FormTextarea
                id="bodyTemplate"
                inputId="webhook-modal-body-template"
                placeholder={BODY_TEMPLATE_PLACEHOLDER}
                rows={3}
              />

              <p className="text-subdued text-xs">{t("WebhookModal.bodyTemplateDescription")}</p>
            </div>

            <FormCheckbox id="enabled" inputId="webhook-modal-enabled" label={t("WebhookModal.enabled")} />
          </AppCardBody>

          <UnsavedChangesBar
            anchorScope="webhook-modal"
            creating={!form.id}
            store={webhookModalStore}
            onSave={webhookModalStore.onSubmit}
          />
        </AppCard>
      </AppForm>
    </AppModal>
  );
});
