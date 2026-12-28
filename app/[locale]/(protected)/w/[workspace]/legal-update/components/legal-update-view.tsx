"use client";

/* eslint-disable react/jsx-newline -- Legal prose deliberately mixes text and links. */

import type { LegalUpdateStatus } from "@/features/legal/get-legal-status.interactor";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";

import { workspaceListName } from "@/app/components/workspaces/workspace-identity";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardFooter } from "@/components/card/app-card-footer";
import { CardHeroHeader } from "@/components/card/card-hero-header";
import { AppLink } from "@/components/shared/app-link";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SUBSCRIPTION_MOVE, SUBSCRIPTION_MOVE_PROCESSOR } from "@/constants/legal-documents";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { runUserAction } from "@/core/errors/report-application-error";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

type Props = { status: LegalUpdateStatus };

const LegalUpdateViewContent = observer(({ status }: Props) => {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const { legalUpdateStore: store, loadingOverlayStore, workspacesStore } = useRootStore();

  useEffect(() => store.onInitOrRefresh(), [store]);

  const { current, items } = workspacesStore;
  const fallback = t("Workspaces.fallbackName");
  const workspace = current
    ? workspaceListName(current, items, fallback, (date) => t("Workspaces.unnamedCreated", { name: fallback, date }))
    : fallback;

  const deadline = status.effectiveAt
    ? intlStore.formatDescriptiveLongDate(new Date(status.effectiveAt), { timeZone: "UTC" })
    : null;
  const move = status.subscriptionMove;
  const subtitle = deadline
    ? SUBSCRIPTION_MOVE && status.isSystemAdministrator
      ? t("LegalUpdateView.moveSubtitle", { date: deadline })
      : t("LegalUpdateView.subtitle", { date: deadline })
    : undefined;

  return (
    <AppCard className="max-w-2xl">
      <CardHeroHeader subtitle={subtitle} title={t("LegalUpdateView.title")} />

      <AppCardBody>
        <p className="text-sm text-subdued">
          {t("LegalUpdateView.description")}{" "}
          <AppLink appearance="inline" href="/terms" target="_blank">
            {t("LegalUpdateView.terms")}
          </AppLink>
          ,{" "}
          <AppLink appearance="inline" href="/dpa" target="_blank">
            {t("LegalUpdateView.dpa")}
          </AppLink>
          ,{" "}
          <AppLink appearance="inline" href="/privacy" target="_blank">
            {t("LegalUpdateView.privacy")}
          </AppLink>{" "}
          {t("LegalUpdateView.and")}{" "}
          <AppLink appearance="inline" href="/subprocessors" target="_blank">
            {t("LegalUpdateView.subprocessors")}
          </AppLink>
          .
        </p>

        {status.isSystemAdministrator ? (
          <p className="text-sm font-medium">{t("LegalUpdateView.workspace", { workspace })}</p>
        ) : null}

        {status.isSystemAdministrator ? (
          <Label className="cursor-pointer gap-3 font-normal leading-normal" htmlFor="legal-acceptance">
            <Checkbox
              aria-required="true"
              checked={store.checked}
              id="legal-acceptance"
              onCheckedChange={(value) => store.setChecked(value === true)}
            />

            <span className="flex flex-col gap-2">
              <span>{t("LegalUpdateView.acceptance")}</span>

              {move ? (
                <span>
                  {t("LegalUpdateView.moveAcceptance", {
                    company: move.company,
                    date: intlStore.formatDescriptiveLongDate(new Date(move.termsVersion), { timeZone: "UTC" }) ?? "",
                    processor: SUBSCRIPTION_MOVE_PROCESSOR[move.route],
                  })}
                </span>
              ) : null}
            </span>
          </Label>
        ) : null}

        {!status.isSystemAdministrator ? (
          <p className="text-sm text-subdued">{t("LegalUpdateView.memberWaiting")}</p>
        ) : null}
      </AppCardBody>

      <AppCardFooter>
        {!status.isSystemAdministrator ? (
          <Button disabled={loadingOverlayStore.isLoading} variant="secondary" onClick={() => window.location.reload()}>
            {t("LegalUpdateView.retry")}
          </Button>
        ) : null}

        {status.isSystemAdministrator ? (
          <Button
            disabled={!store.checked || loadingOverlayStore.isLoading}
            onClick={() => runUserAction(() => store.accept(Boolean(move)))}
          >
            {t("LegalUpdateView.accept")}
          </Button>
        ) : null}
      </AppCardFooter>
    </AppCard>
  );
});

export const LegalUpdateView = serverRenderedClient(LegalUpdateViewContent);
