"use client";

import type { OperatorUserDetailDto } from "@/ee/operator/operator.schema";
import type { OperatorUserRowDto } from "@/ee/operator/operator-lists.schema";
import type { Status } from "@/generated/prisma";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { CircleSlash, RotateCcw } from "lucide-react";

import { AppModal, AppModalTitle } from "@/components/modal/app-modal";
import { APP_MODAL_TITLE_CLASS } from "@/components/modal/app-modal-heading";
import { cn } from "@/core/utils/cn";
import { FormFooterActions } from "@/components/forms/form-footer-actions";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { AppChip } from "@/components/chip/app-chip";
import { InfoRow } from "@/components/shared/info-row";
import { Button } from "@/components/ui/button";
import { FormNumberInput } from "@/components/forms/form-number-input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { useRouter } from "@/i18n/navigation";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import {
  agentCreditsToMicrocents,
  agentMicrocentsToCredits,
  isWholeTenthOfCredit,
} from "@/core/commercial/agent-credits";
import { memberNameOrEmail } from "@/core/utils/member-name";

import { OperatorChipSelect } from "../operator-chip-select";
import { PLATFORM_ACCESS_GRANTED, useOperatorChipOptions } from "../use-operator-chip-options";
import { getOperatorUserDetailAction } from "../../users/actions";

type Props = { user: OperatorUserRowDto | null; onClose: () => void };

export const OperatorUserModal = observer(function OperatorUserModal({ user, onClose }: Props) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const router = useRouter();
  const { operatorUsersStore } = useRootStore();
  const { showConfirmation } = useDeleteConfirmation();
  const options = useOperatorChipOptions();
  const [detail, setDetail] = useState<OperatorUserDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [delta, setDelta] = useState<number | undefined>(undefined);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!user) return;

    setDetail(null);
    setDelta(undefined);

    let cancelled = false;
    setIsLoading(true);
    getOperatorUserDetailAction({ userId: user.id })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) setDetail(res.data);
        else toastZodErrorTree(res.error);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      })
      .catch(reportApplicationError);

    return () => {
      cancelled = true;
    };
  }, [user, userId]);

  if (!user) return null;

  const person = memberNameOrEmail(user);
  const identity = t("OperatorUsers.modal.identity", { person, email: user.email });
  const period = detail?.creditPeriod ?? null;
  const allowanceMissing = period?.blockedReason === "enterprise_allowance_missing";

  const reload = () => {
    if (!user) return;
    setIsLoading(true);
    getOperatorUserDetailAction({ userId: user.id })
      .then((res) => {
        if (res.ok) setDetail(res.data);
        else toastZodErrorTree(res.error);
      })
      .finally(() => setIsLoading(false))
      .catch((error: unknown) => {
        setDetail(null);
        reportApplicationError(error);
      });
  };

  const applyCorrection = () => {
    const creditDelta = delta;
    if (!period || creditDelta === undefined || !isWholeTenthOfCredit(creditDelta)) return;
    const deltaMicrocents = agentCreditsToMicrocents(creditDelta);
    if (deltaMicrocents === 0) return;

    showConfirmation({
      title: t("OperatorConsole.confirm.title"),
      message: t("OperatorUsers.modal.adjustmentConfirm", {
        name: identity,
        ...intlStore.formatAgentCredits(agentMicrocentsToCredits(deltaMicrocents)),
      }),
      confirmLabel: t("Common.actions.confirm"),
      confirmVariant: "default",
      successKey: "Common.notifications.updated",
      onConfirm: async () => {
        const committed = await operatorUsersStore.applyCreditCorrection({
          companyId: user.companyId,
          userId: user.id,
          creditDelta,
          periodStart: period.periodStart.toISOString(),
          periodEnd: period.periodEnd.toISOString(),
          operationId: globalThis.crypto.randomUUID(),
        });
        if (committed) {
          setDelta(undefined);
          reload();
        }
        return committed;
      },
    });
  };

  const confirmReset = (mode: "baseAllowance" | "zeroBalance", label: string) => {
    if (!period) return;

    showConfirmation({
      title: t("OperatorUsers.reset.title"),
      message: t("OperatorUsers.confirm.reset", { name: identity, value: label }),
      confirmLabel: t("Common.actions.confirm"),
      confirmVariant: "default",
      successKey: "Common.notifications.updated",
      onConfirm: async () => {
        const committed = await operatorUsersStore.resetCredits({
          userId: user.id,
          mode,
          operationId: globalThis.crypto.randomUUID(),
        });
        if (committed) reload();
        return committed;
      },
    });
  };

  return (
    <AppModal
      titleInContent
      actions={
        period && !allowanceMissing
          ? [
              {
                id: "reset-base-allowance",
                anchorId: "operator-user-reset-base",
                label: t("OperatorUsers.reset.baseAllowance"),
                icon: RotateCcw,
                onClick: () => confirmReset("baseAllowance", t("OperatorUsers.reset.baseAllowance")),
              },
              {
                id: "reset-zero-balance",
                anchorId: "operator-user-reset-zero",
                label: t("OperatorUsers.reset.zeroBalance"),
                icon: CircleSlash,
                variant: "destructive",
                onClick: () => confirmReset("zeroBalance", t("OperatorUsers.reset.zeroBalance")),
              },
            ]
          : []
      }
      open={user !== null}
      size="3xl"
      title={person}
      onClose={onClose}
    >
      <AppCard>
        <AppCardHeader>
          <div className="flex min-w-0 items-center gap-2">
            <AppModalTitle className={cn("grow truncate", APP_MODAL_TITLE_CLASS)}>{person}</AppModalTitle>

            {user.isPlatformOperator ? (
              <AppChip size="sm" variant="secondary">
                {t("OperatorUsers.values.operator")}
              </AppChip>
            ) : null}
          </div>
        </AppCardHeader>

        <AppCardBody>
          <div className="flex flex-col gap-1.5">
            <InfoRow label={t("Common.table.columns.email")}>{user.email}</InfoRow>

            <InfoRow label={t("Common.table.columns.workspace")}>
              <span className="block break-all whitespace-normal">{user.workspaceLabel}</span>
            </InfoRow>

            <InfoRow label={t("Common.table.columns.lastActiveAt")}>
              {user.lastActiveAt ? intlStore.formatDescriptiveShortDateTime(user.lastActiveAt) : "-"}
            </InfoRow>

            <InfoRow label={t("Common.table.columns.createdAt")}>
              {intlStore.formatDescriptiveShortDateTime(user.createdAt)}
            </InfoRow>
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-x-sm font-medium">{t("OperatorUsers.modal.access")}</h3>

            <div className="flex flex-col gap-1.5">
              <InfoRow label={t("Common.table.columns.status")}>
                <OperatorChipSelect
                  confirmMessage={(option) =>
                    t("OperatorUsers.confirm.status", { name: identity, value: option.label })
                  }
                  confirmTitle={t("OperatorConsole.confirm.title")}
                  emptyLabel="-"
                  options={options.accountStatus}
                  value={user.status}
                  onCommit={(value) => operatorUsersStore.updateStatus({ userId: user.id, status: value as Status })}
                />
              </InfoRow>

              <InfoRow label={t("Common.table.columns.operator")}>
                <OperatorChipSelect
                  confirmMessage={(option) =>
                    t("OperatorUsers.confirm.operator", { name: identity, value: option.label })
                  }
                  confirmTitle={t("OperatorConsole.confirm.title")}
                  emptyLabel="-"
                  options={options.platformAccess}
                  readOnly={detail?.isCurrentOperator ?? true}
                  value={String(user.isPlatformOperator)}
                  onCommit={(value) =>
                    operatorUsersStore.updatePlatformAccess({
                      userId: user.id,
                      isPlatformOperator: value === PLATFORM_ACCESS_GRANTED,
                    })
                  }
                />
              </InfoRow>
            </div>
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-x-sm font-medium">{t("OperatorUsers.credits.title")}</h3>

            {isLoading ? <Skeleton className="h-28 w-full" /> : null}

            {period ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <InfoRow label={t("OperatorUsers.credits.remaining")}>
                    {intlStore.formatAgentCredits(agentMicrocentsToCredits(period.remainingMicrocents)).amount}
                  </InfoRow>

                  <InfoRow label={t("OperatorUsers.credits.base")}>
                    {intlStore.formatAgentCredits(agentMicrocentsToCredits(period.baseAllowanceMicrocents)).amount}
                  </InfoRow>

                  <InfoRow label={t("OperatorUsers.credits.adjustments")}>
                    {intlStore.formatAgentCredits(agentMicrocentsToCredits(period.adjustmentMicrocents)).amount}
                  </InfoRow>

                  <InfoRow label={t("OperatorUsers.credits.committed")}>
                    {intlStore.formatAgentCredits(agentMicrocentsToCredits(period.committedMicrocents)).amount}
                  </InfoRow>
                </div>

                {allowanceMissing ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-muted-foreground">
                      {t("OperatorUsers.credits.allowanceMissingDescription")}
                    </p>

                    <Button
                      className="w-full"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        onClose();
                        router.push(`/operator/workspaces?searchTerm=${encodeURIComponent(user.email)}`);
                      }}
                    >
                      {t("OperatorUsers.credits.setAllowance")}
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-end gap-2">
                      <div className="flex-1 space-y-1.5">
                        <FormNumberInput
                          id="operator-modal-delta"
                          label={t("OperatorUsers.adjustment.deltaLabel")}
                          placeholder={t("OperatorUsers.adjustment.deltaPlaceholder")}
                          value={delta}
                          onValueChange={setDelta}
                        />
                      </div>
                    </div>

                    <p className="text-xs text-muted-foreground">
                      {t("OperatorUsers.adjustment.expiresAt", {
                        date: intlStore.formatDescriptiveShortDate(period.periodEnd),
                      })}
                    </p>
                  </>
                )}
              </>
            ) : null}

            {!isLoading && detail && !period ? (
              <p className="text-xs text-muted-foreground">{t("OperatorUsers.credits.unavailableDescription")}</p>
            ) : null}
          </div>
        </AppCardBody>

        {period && !allowanceMissing ? (
          <FormFooterActions anchorScope="operator-user-modal" dirty={delta !== undefined} onSave={applyCorrection} />
        ) : null}
      </AppCard>
    </AppModal>
  );
});
