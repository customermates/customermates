"use client";

import type { OperatorWorkspaceRowDto } from "@/ee/operator/operator-lists.schema";
import type { OperatorWorkspaceStatsDto } from "@/ee/operator/operator.schema";
import type { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { z } from "zod";

import { SubscriptionPlan as SubscriptionPlanEnum } from "@/generated/prisma";
import {
  MAX_ENTERPRISE_FILE_STORAGE_GB_PER_USER,
  UpdateEnterpriseFileStorageSchema,
  UpdateHostedAiEnterpriseAllowanceSchema,
} from "@/ee/operator/operator.schema";
import { ENTERPRISE_DEFAULT_FILE_STORAGE_BYTES_PER_USER, GIB } from "@/core/commercial/plan-catalog";

import { AppModal, AppModalTitle } from "@/components/modal/app-modal";
import { APP_MODAL_TITLE_CLASS } from "@/components/modal/app-modal-heading";
import { cn } from "@/core/utils/cn";
import { ConfirmDialog } from "@/components/modal/confirm-dialog";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { AppChip } from "@/components/chip/app-chip";
import { ClickableChip } from "@/components/chip/clickable-chip";
import { InfoRow } from "@/components/shared/info-row";
import { focusFirstInvalidField } from "@/components/forms/focus-first-invalid-field";
import { FormInputChips } from "@/components/forms/form-input-chips";
import { FormIsoDatePicker } from "@/components/forms/form-iso-date-picker";
import { FormLabel } from "@/components/forms/form-label";
import { FormNumberInput } from "@/components/forms/form-number-input";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { parseInWords } from "@/core/validation/parse-in-words";

import { OperatorChipSelect } from "../operator-chip-select";
import { useOperatorChipOptions } from "../use-operator-chip-options";
import { getOperatorWorkspaceStatsAction } from "../../workspaces/actions";
import { getOperatorWorkspaceTagsAction } from "../../actions";
import { OperatorWorkspaceUsageSection } from "../usage/operator-workspace-usage-section";

type Props = { workspace: OperatorWorkspaceRowDto | null; onClose: () => void };

function storageGigabytes(bytes: number | null): number | undefined {
  return bytes === null ? undefined : Math.round(bytes / GIB);
}

function toDateInput(value: Date | null): string {
  if (!value) return "";
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export const OperatorWorkspaceModal = observer(function OperatorWorkspaceModal({ workspace, onClose }: Props) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const { operatorWorkspacesStore } = useRootStore();
  const { showConfirmation } = useDeleteConfirmation();
  const options = useOperatorChipOptions();
  const [stats, setStats] = useState<OperatorWorkspaceStatsDto | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [allowance, setAllowance] = useState<number | undefined>(undefined);
  const [fileStorage, setFileStorage] = useState<number | undefined>(undefined);
  const [trialEnd, setTrialEnd] = useState("");
  const [billingId, setBillingId] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [knownTags, setKnownTags] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState("");
  const [saveRefused, setSaveRefused] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const companyId = workspace?.id ?? null;

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;

    setStats(null);
    setAllowance(workspace.enterpriseCreditsPerUser ?? undefined);
    setFileStorage(storageGigabytes(workspace.enterpriseFileStorageBytesPerUser));
    setTrialEnd(toDateInput(workspace.trialEndDate));
    setBillingId(workspace.lemonSqueezyId ?? "");
    setTags(workspace.tags);
    setDeleting(false);
    setReason("");
    setSaveRefused(false);

    let cancelled = false;

    void getOperatorWorkspaceTagsAction()
      .then((available) => {
        if (!cancelled) setKnownTags(available);
      })
      .catch(reportApplicationError);

    setIsLoadingStats(true);
    void getOperatorWorkspaceStatsAction({ companyId: workspace.id })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) setStats(res.data);
        else toastZodErrorTree(res.error);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStats(false);
      })
      .catch(reportApplicationError);

    return () => {
      cancelled = true;
    };
  }, [companyId]);

  if (!workspace) return null;

  const isEnterprise = workspace.plan === SubscriptionPlanEnum.enterprise;
  const clearingBinding = Boolean(workspace.lemonSqueezyId) && billingId.trim().length === 0;
  const tagsDirty = tags.join("\u0000") !== workspace.tags.join("\u0000");
  const termsDirty = trialEnd !== toDateInput(workspace.trialEndDate) || billingId !== (workspace.lemonSqueezyId ?? "");
  const allowanceDirty = isEnterprise && allowance !== (workspace.enterpriseCreditsPerUser ?? undefined);
  const fileStorageDirty =
    isEnterprise && fileStorage !== storageGigabytes(workspace.enterpriseFileStorageBytesPerUser);
  const tagSuggestions = knownTags.filter(
    (tag) => !tags.some((applied) => applied.toLowerCase() === tag.toLowerCase()),
  );

  const nextTrialEnd = trialEnd ? new Date(`${trialEnd}T23:59:59.999`) : null;
  const refusal = (schema: z.ZodType, value: unknown) => parseInWords(schema, value, t).error?.issues[0]?.message;
  const errors = {
    trialEnd: refusal(z.date().nullable(), nextTrialEnd),
    allowance: allowanceDirty
      ? refusal(UpdateHostedAiEnterpriseAllowanceSchema.shape.creditsPerUser, allowance)
      : undefined,
    fileStorage: fileStorageDirty
      ? refusal(UpdateEnterpriseFileStorageSchema.shape.gigabytesPerUser, fileStorage)
      : undefined,
  };
  const shownErrors: Partial<typeof errors> = saveRefused ? errors : {};

  const save = () => {
    const refused = Object.values(errors).some(Boolean);
    setSaveRefused(refused);
    if (refused) {
      focusFirstInvalidField(cardRef.current);
      return;
    }
    const creditsPerUser = allowance;
    const trimmedId = billingId.trim();
    const gigabytesPerUser = fileStorage;

    const details = [
      ...(tagsDirty
        ? [
            tags.length > 0
              ? t("OperatorConsole.confirm.tags", { name: workspace.workspaceLabel, value: tags.join(", ") })
              : t("OperatorConsole.confirm.tagsCleared", { name: workspace.workspaceLabel }),
          ]
        : []),
      ...(termsDirty
        ? [
            clearingBinding
              ? t("OperatorConsole.confirm.termsClearingBilling", { name: workspace.workspaceLabel })
              : t("OperatorConsole.confirm.terms", { name: workspace.workspaceLabel }),
          ]
        : []),
      ...(allowanceDirty && creditsPerUser !== undefined
        ? [
            t("OperatorConsole.confirm.allowance", {
              name: workspace.workspaceLabel,
              value: intlStore.formatNumber(creditsPerUser),
            }),
          ]
        : []),
      ...(fileStorageDirty && gigabytesPerUser !== undefined
        ? [
            t("OperatorConsole.confirm.fileStorage", {
              name: workspace.workspaceLabel,
              value: intlStore.formatNumber(gigabytesPerUser),
            }),
          ]
        : []),
    ];

    showConfirmation({
      title: t("OperatorConsole.confirm.title"),
      message:
        details.length === 1 ? details[0] : t("OperatorConsole.confirm.changes", { name: workspace.workspaceLabel }),
      details: details.length === 1 ? undefined : details,
      confirmLabel: t("Common.actions.confirm"),
      confirmVariant: termsDirty && clearingBinding ? "destructive" : "default",
      successKey: "Common.notifications.updated",
      onConfirm: async () => {
        if (tagsDirty && !(await operatorWorkspacesStore.updateTags({ companyId: workspace.id, tags }))) return false;
        if (
          termsDirty &&
          !(await operatorWorkspacesStore.updateSubscriptionTerms({
            companyId: workspace.id,
            trialEndDate: nextTrialEnd ? nextTrialEnd.toISOString() : null,
            lemonSqueezyId: trimmedId.length > 0 ? trimmedId : null,
          }))
        )
          return false;
        if (
          allowanceDirty &&
          creditsPerUser !== undefined &&
          !(await operatorWorkspacesStore.updateEnterpriseAllowance({ companyId: workspace.id, creditsPerUser }))
        )
          return false;
        if (fileStorageDirty && gigabytesPerUser !== undefined)
          return operatorWorkspacesStore.updateEnterpriseFileStorage({ companyId: workspace.id, gigabytesPerUser });
        return true;
      },
    });
  };

  const deleteWorkspace = async () => {
    const committed = await operatorWorkspacesStore.deleteWorkspace({
      companyId: workspace.id,
      confirmWorkspaceLabel: workspace.workspaceLabel,
      reason: reason.trim(),
    });
    if (!committed) return;
    setDeleting(false);
    onClose();
  };

  return (
    <AppModal
      titleInContent
      actions={[
        {
          id: "delete-workspace",
          anchorId: "operator-modal-delete",
          label: t("OperatorWorkspaces.delete.action"),
          icon: Trash2,
          variant: "destructive",
          onClick: () => {
            setReason("");
            setDeleting(true);
          },
        },
      ]}
      open={workspace !== null}
      size="3xl"
      title={workspace.workspaceLabel}
      onClose={onClose}
    >
      <AppCard ref={cardRef} className="relative">
        <AppCardHeader>
          <div className="flex min-w-0 items-center gap-2">
            <AppModalTitle className={cn("min-w-0 grow break-all", APP_MODAL_TITLE_CLASS)}>
              {workspace.workspaceLabel}
            </AppModalTitle>

            {workspace.plan ? (
              <AppChip size="sm" variant="secondary">
                {t(`Subscription.planNames.${workspace.plan}`)}
              </AppChip>
            ) : null}
          </div>
        </AppCardHeader>

        <AppCardBody className="pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]">
          <div className="flex flex-col gap-1.5">
            <InfoRow label={t("Common.table.columns.owner")}>{workspace.ownerEmail ?? "-"}</InfoRow>

            <InfoRow label={t("Common.table.columns.members")}>
              {t("OperatorWorkspaces.values.members", {
                active: workspace.activeUserCount,
                total: workspace.userCount,
              })}
            </InfoRow>

            <InfoRow label={t("Common.table.columns.createdAt")}>
              {intlStore.formatDescriptiveShortDateTime(workspace.createdAt)}
            </InfoRow>

            <InfoRow label={t("OperatorWorkspaces.modal.workspaceId")}>{workspace.id}</InfoRow>
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <div className="space-y-1">
              <h3 className="text-x-sm font-medium">{t("OperatorWorkspaces.tags.title")}</h3>

              <p className="text-xs text-muted-foreground">{t("OperatorWorkspaces.tags.description")}</p>
            </div>

            <div className="flex items-end gap-2">
              <FormInputChips
                arrayMode
                containerClassName="flex-1"
                id="operator-modal-tags"
                label={t("OperatorWorkspaces.tags.label")}
                placeholder={t("OperatorWorkspaces.tags.placeholder")}
                value={tags}
                onValueChange={setTags}
              />
            </div>

            {tagSuggestions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-xs text-muted-foreground">{t("OperatorWorkspaces.tags.suggestions")}</span>

                {tagSuggestions.map((tag) => (
                  <ClickableChip key={tag} size="sm" onClick={() => setTags([...tags, tag])}>
                    {tag}
                  </ClickableChip>
                ))}
              </div>
            ) : null}
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-x-sm font-medium">{t("OperatorWorkspaces.modal.subscription")}</h3>

            <div className="flex flex-col gap-1.5">
              <InfoRow label={t("Common.table.columns.plan")}>
                <OperatorChipSelect
                  confirmMessage={(option) =>
                    t("OperatorConsole.confirm.plan", { name: workspace.workspaceLabel, value: option.label })
                  }
                  confirmTitle={t("OperatorConsole.confirm.title")}
                  emptyLabel={t("OperatorUsers.values.noSubscription")}
                  options={options.plan}
                  readOnly={!workspace.ownerUserId || !workspace.subscriptionUpdatedAt}
                  value={workspace.plan}
                  onCommit={(value) =>
                    operatorWorkspacesStore.correctSubscription({
                      userId: workspace.ownerUserId ?? "",
                      plan: value as SubscriptionPlan,
                      status: workspace.subscriptionStatus as SubscriptionStatus,
                      quantity: workspace.seats,
                    })
                  }
                />
              </InfoRow>

              <InfoRow label={t("Common.table.columns.subscription")}>
                <OperatorChipSelect
                  confirmMessage={(option) =>
                    t("OperatorConsole.confirm.subscription", { name: workspace.workspaceLabel, value: option.label })
                  }
                  confirmTitle={t("OperatorConsole.confirm.title")}
                  emptyLabel={t("OperatorUsers.values.noSubscription")}
                  options={options.subscription}
                  readOnly={!workspace.ownerUserId || !workspace.subscriptionUpdatedAt}
                  value={workspace.subscriptionStatus}
                  onCommit={(value) =>
                    operatorWorkspacesStore.correctSubscription({
                      userId: workspace.ownerUserId ?? "",
                      plan: workspace.plan as SubscriptionPlan,
                      status: value as SubscriptionStatus,
                      quantity: workspace.seats,
                    })
                  }
                />
              </InfoRow>
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <FormIsoDatePicker
                  clearable={false}
                  containerClassName="flex-1"
                  error={shownErrors.trialEnd}
                  id="operator-modal-trial"
                  label={t("OperatorWorkspaces.terms.trialEnd")}
                  value={trialEnd}
                  onValueChange={(value) => setTrialEnd(value ?? "")}
                />
              </div>

              <div className="flex-1 space-y-1.5">
                <FormLabel htmlFor="operator-modal-billing">{t("OperatorWorkspaces.terms.billingId")}</FormLabel>

                <Input
                  autoComplete="off"
                  id="operator-modal-billing"
                  placeholder={t("OperatorWorkspaces.terms.billingIdPlaceholder")}
                  value={billingId}
                  onChange={(event) => setBillingId(event.target.value)}
                />
              </div>
            </div>

            {clearingBinding ? (
              <p className="text-xs text-muted-foreground">{t("OperatorWorkspaces.terms.billingWarning")}</p>
            ) : null}
          </div>

          {isEnterprise ? (
            <>
              <Separator />

              <div className="flex flex-col gap-3">
                <div className="space-y-1">
                  <h3 className="text-x-sm font-medium">{t("OperatorWorkspaces.allowance.title")}</h3>

                  <p className="text-xs text-muted-foreground">
                    {t("OperatorWorkspaces.allowance.warningDescription")}
                  </p>
                </div>

                <div className="flex items-end gap-2">
                  <FormNumberInput
                    containerClassName="flex-1"
                    error={shownErrors.allowance}
                    id="operator-modal-allowance"
                    label={t("OperatorWorkspaces.allowance.label")}
                    min={1}
                    value={allowance}
                    onValueChange={setAllowance}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <div className="space-y-1">
                  <h3 className="text-x-sm font-medium">{t("OperatorWorkspaces.fileStorage.title")}</h3>

                  <p className="text-xs text-muted-foreground">
                    {t("OperatorWorkspaces.fileStorage.description", {
                      size: ENTERPRISE_DEFAULT_FILE_STORAGE_BYTES_PER_USER / GIB,
                    })}
                  </p>
                </div>

                <div className="flex items-end gap-2">
                  <FormNumberInput
                    containerClassName="flex-1"
                    error={shownErrors.fileStorage}
                    id="operator-modal-file-storage"
                    label={t("OperatorWorkspaces.fileStorage.label")}
                    max={MAX_ENTERPRISE_FILE_STORAGE_GB_PER_USER}
                    min={1}
                    value={fileStorage}
                    onValueChange={setFileStorage}
                  />
                </div>
              </div>
            </>
          ) : null}

          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-x-sm font-medium">{t("OperatorWorkspaces.stats.title")}</h3>

            {isLoadingStats ? <Skeleton className="h-32 w-full" /> : null}

            {stats ? (
              <div className="flex flex-col gap-1.5">
                <InfoRow label={t("OperatorWorkspaces.stats.lists")}>{intlStore.formatNumber(stats.lists)}</InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.records")}>{intlStore.formatNumber(stats.records)}</InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.threads")}>
                  {intlStore.formatNumber(stats.messagingThreads)}
                </InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.messages")}>
                  {intlStore.formatNumber(stats.messagingMessages)}
                </InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.assistantConversations")}>
                  {intlStore.formatNumber(stats.agentConversations)}
                </InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.connectedAccounts")}>
                  {intlStore.formatNumber(stats.connectedAccounts)}
                </InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.lastActive")}>
                  {stats.lastActiveAt
                    ? intlStore.formatDescriptiveShortDateTime(stats.lastActiveAt)
                    : t("OperatorWorkspaces.stats.never")}
                </InfoRow>

                <InfoRow label={t("OperatorWorkspaces.stats.lastActivity")}>
                  {stats.lastActivityAt
                    ? intlStore.formatDescriptiveShortDateTime(stats.lastActivityAt)
                    : t("OperatorWorkspaces.stats.never")}
                </InfoRow>
              </div>
            ) : null}
          </div>

          <Separator />

          <OperatorWorkspaceUsageSection key={workspace.id} companyId={workspace.id} createdAt={workspace.createdAt} />
        </AppCardBody>

        {(tagsDirty || termsDirty || allowanceDirty || fileStorageDirty) && (
          <UnsavedChangesBar
            anchorScope="operator-modal"
            onCancel={() => {
              setAllowance(workspace.enterpriseCreditsPerUser ?? undefined);
              setFileStorage(storageGigabytes(workspace.enterpriseFileStorageBytesPerUser));
              setTrialEnd(toDateInput(workspace.trialEndDate));
              setBillingId(workspace.lemonSqueezyId ?? "");
              setTags(workspace.tags);
              setSaveRefused(false);
            }}
            onDismiss={onClose}
            onSave={save}
          />
        )}
      </AppCard>

      <ConfirmDialog
        confirmDisabled={reason.trim().length === 0}
        confirmLabel={t("Common.actions.delete")}
        confirmationText={workspace.workspaceLabel}
        description={t("OperatorWorkspaces.delete.warningDescription", {
          name: workspace.workspaceLabel,
          members: workspace.userCount,
        })}
        open={deleting}
        title={t("OperatorWorkspaces.delete.confirmTitle")}
        onCancel={() => setDeleting(false)}
        onConfirm={deleteWorkspace}
      >
        <div className="space-y-1.5">
          <FormLabel htmlFor="operator-modal-reason">{t("OperatorWorkspaces.delete.reasonLabel")}</FormLabel>

          <Input
            autoComplete="off"
            id="operator-modal-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
      </ConfirmDialog>
    </AppModal>
  );
});
