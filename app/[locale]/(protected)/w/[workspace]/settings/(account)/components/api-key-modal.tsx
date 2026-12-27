"use client";

import { useEffect, useRef } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { ArrowRight, CalendarIcon, ChevronLeft, KeyRound, Trash2 } from "lucide-react";

import { AiConnectionFlow } from "@/components/ai-connection/ai-connection-flow";
import { Button } from "@/components/ui/button";
import { AppModal } from "@/components/modal/app-modal";
import { AppModalHeading } from "@/components/modal/app-modal-heading";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { fieldDescribedBy } from "@/components/forms/field-ids";
import { AppForm } from "@/components/forms/form-context";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { FormInput } from "@/components/forms/form-input";
import { Calendar, focusCalendarDay } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/core/utils/cn";
import { FormLabel } from "@/components/forms/form-label";
import { useFormFieldErrors } from "@/components/forms/use-form-field";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { Alert } from "@/components/shared/alert";
import { CopyableCode } from "@/components/shared/copyable-code";
import { InfoRow } from "@/components/shared/info-row";
import { getApiKeyMaximumExpirationDate, isApiKeyExpirationDateAllowed } from "@/features/api-key/api-key-expiration";
import { Action } from "@/generated/prisma";

const ExpiresInPicker = observer(() => {
  const t = useTranslations();
  const { apiKeyModalStore } = useRootStore();
  const intlStore = useHydratedIntlStore();
  const { expiresAt } = apiKeyModalStore;
  const { hasError, message } = useFormFieldErrors("expiresIn");

  const today = new Date();
  const firstMonth = new Date(today.getFullYear(), today.getMonth());
  const lastMonth = getApiKeyMaximumExpirationDate(today);

  return (
    <div className="space-y-1.5">
      <FormLabel fieldId="expiresIn" htmlFor="api-key-expires">
        {t("ApiKeyModal.expiresIn")}
      </FormLabel>

      <Popover>
        <PopoverTrigger asChild>
          <Button
            aria-describedby={fieldDescribedBy("api-key-expires", message)}
            aria-invalid={hasError}
            className={cn("w-full justify-start text-left font-normal", !expiresAt && "text-muted-foreground")}
            disabled={apiKeyModalStore.isDisabled}
            id="api-key-expires"
            type="button"
            variant="field"
          >
            <CalendarIcon className="mr-2 size-4" />

            {expiresAt ? (
              intlStore.formatDescriptiveLongDate(expiresAt)
            ) : (
              <span>{t("ApiKeyModal.expiresInPlaceholder")}</span>
            )}
          </Button>
        </PopoverTrigger>

        <PopoverContent align="start" className="w-auto p-0" onOpenAutoFocus={focusCalendarDay}>
          <Calendar
            captionLayout="dropdown"
            disabled={(date) => !isApiKeyExpirationDateAllowed(date, today)}
            endMonth={lastMonth}
            mode="single"
            selected={expiresAt ?? undefined}
            startMonth={firstMonth}
            onSelect={(next) => apiKeyModalStore.setExpiresAt(next ?? null)}
          />

          <div className="border-t border-border p-2">
            <Button
              className="w-full"
              disabled={expiresAt === null}
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => apiKeyModalStore.setExpiresAt(null)}
            >
              {t("ApiKeyModal.expiresInPlaceholder")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <FormFieldNotes domId="api-key-expires" error={message} />
    </div>
  );
});

export const ApiKeyModal = observer(() => {
  const t = useTranslations();
  const { apiKeyModalStore, apiKeysStore } = useRootStore();
  const intlStore = useHydratedIntlStore();
  const { aiConnectionStore, createdKey, creationPath, isLoading, close, mode, purpose, viewingKey } = apiKeyModalStore;
  const { showDeleteConfirmation } = useDeleteConfirmation();

  const connectsApp = purpose === "app";
  const isView = mode === "view" && viewingKey !== null;
  const isPlain = mode === "create" && creationPath === "plain";
  const isWizard = mode === "create" && creationPath === "wizard";
  const standardOptionRef = useRef<HTMLButtonElement>(null);
  const previousCreationPath = useRef(creationPath);

  useEffect(() => {
    if (previousCreationPath.current === creationPath) return;

    if (creationPath === "plain") document.getElementById("api-key-name")?.focus();
    else if (previousCreationPath.current === "plain") standardOptionRef.current?.focus();

    previousCreationPath.current = creationPath;
  }, [creationPath]);

  const optionsTitle = connectsApp ? t("Connections.apps.connect") : t("ApiKeyModal.newTitle");
  const wizardTitle =
    aiConnectionStore.route.screen === "providers"
      ? optionsTitle
      : aiConnectionStore.route.screen === "claude"
        ? t("OnboardingWizard.ai.screen.claude.title")
        : aiConnectionStore.route.screen === "openai"
          ? t("OnboardingWizard.ai.screen.openai.title")
          : aiConnectionStore.route.screen === "other"
            ? t("OnboardingWizard.ai.other.title")
            : t("OnboardingWizard.ai.screen.setup.title", {
                provider: t(`OnboardingWizard.ai.choices.${aiConnectionStore.route.provider}`),
              });

  const title = isView
    ? viewingKey?.name?.trim() || t("ApiKeysCard.unnamed")
    : isPlain || createdKey
      ? t("ApiKeyModal.newTitle")
      : wizardTitle;

  const standardOption = (
    <Button
      ref={standardOptionRef}
      className="h-auto w-full justify-start gap-3 whitespace-normal rounded-xl p-4 text-left"
      data-api-key-option="plain"
      id="api-key-option-standard"
      type="button"
      variant="secondary"
      onClick={apiKeyModalStore.choosePlain}
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
      >
        <KeyRound className="size-5" />
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">{t("ApiKeyModal.standardTitle")}</span>

        <span className="text-xs font-normal text-muted-foreground">{t("ApiKeyModal.standardDescription")}</span>
      </span>

      <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Button>
  );

  const providerIntro = connectsApp ? (
    <p className="text-sm text-muted-foreground">{t("ApiKeyModal.quickDescription")}</p>
  ) : (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("ApiKeyModal.addDescription")}</p>

      {standardOption}

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{t("ApiKeyModal.quickTitle")}</h3>

        <p className="text-xs text-muted-foreground">{t("ApiKeyModal.quickDescription")}</p>
      </div>
    </div>
  );

  return (
    <AppModal
      titleInContent
      actions={
        isView && viewingKey && apiKeyModalStore.allows(Action.delete)
          ? [
              {
                id: "delete-api-key",
                anchorId: "api-key-delete",
                label: t("Common.actions.delete"),
                icon: Trash2,
                variant: "destructive",
                disabled: isLoading,
                onClick: () =>
                  showDeleteConfirmation(async () => {
                    const deleted = await apiKeysStore.delete(viewingKey.id);
                    if (deleted) close();
                    return deleted;
                  }, viewingKey.name?.trim() || undefined),
              },
            ]
          : isPlain && !createdKey
            ? [
                {
                  id: "api-key-back",
                  label: t("Common.actions.back"),
                  icon: ChevronLeft,
                  disabled: isLoading,
                  onClick: apiKeyModalStore.backToOptions,
                },
              ]
            : isWizard && aiConnectionStore.route.screen !== "providers"
              ? [
                  {
                    id: "api-key-wizard-back",
                    label: t("Common.actions.back"),
                    icon: ChevronLeft,
                    disabled: aiConnectionStore.isCreating,
                    onClick: aiConnectionStore.backToProviders,
                  },
                ]
              : []
      }
      size="xl"
      store={apiKeyModalStore}
      title={title}
    >
      <AppForm store={apiKeyModalStore}>
        <AppCard className="relative">
          <AppModalHeading kind={isView ? t("ApiKeyModal.title") : undefined} title={title} />

          <AppCardBody className="pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
            {isView && viewingKey ? (
              <div className="flex flex-col gap-2">
                <InfoRow label={t("Common.table.columns.createdAt")}>
                  {intlStore.formatDescriptiveShortDateTime(viewingKey.createdAt)}
                </InfoRow>

                {viewingKey.expiresAt ? (
                  <InfoRow label={t("Common.table.columns.expiresAt")}>
                    {intlStore.formatDescriptiveShortDateTime(viewingKey.expiresAt)}
                  </InfoRow>
                ) : null}

                {viewingKey.lastRequest ? (
                  <InfoRow label={t("Common.table.columns.lastRequest")}>
                    {intlStore.formatDescriptiveShortDateTime(viewingKey.lastRequest)}
                  </InfoRow>
                ) : null}
              </div>
            ) : createdKey ? (
              <Alert hideIcon className="mb-4" variant="success">
                <div className="flex flex-col gap-2">
                  <p className="text-x-md">{t("ApiKeyModal.keyCreated")}</p>

                  <CopyableCode value={createdKey} />

                  <p className="text-x-sm">{t("ApiKeyModal.keyWarning")}</p>
                </div>
              </Alert>
            ) : isPlain ? (
              <>
                <FormInput required id="name" inputId="api-key-name" />

                <ExpiresInPicker />
              </>
            ) : isWizard ? (
              <AiConnectionFlow
                afterProviders={connectsApp ? standardOption : null}
                backLabel={t("ApiKeyModal.backToOptions")}
                beforeProviders={providerIntro}
                store={aiConnectionStore}
                substepHeaderMode="dialog"
                onKeyCreated={apiKeyModalStore.refreshAfterQuickConnection}
              />
            ) : null}
          </AppCardBody>

          {isPlain && !createdKey ? (
            <UnsavedChangesBar creating anchorScope="api-key" store={apiKeyModalStore} />
          ) : null}
        </AppCard>
      </AppForm>
    </AppModal>
  );
});
