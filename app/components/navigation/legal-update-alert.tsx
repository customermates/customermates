"use client";

import type { LegalUpdateStatus } from "@/features/legal/get-legal-status.interactor";

import { AlertCircle, ArrowRight, Info } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { SUBSCRIPTION_MOVE } from "@/constants/legal-documents";
import { cn } from "@/core/utils/cn";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { IntlLink } from "@/i18n/navigation";

type Props = {
  status: LegalUpdateStatus;
  onNavigate: () => void;
};

export function LegalUpdateAlert({ status, onNavigate }: Props) {
  const t = useTranslations();
  const intlStore = useHydratedIntlStore();
  const effectiveAt = status.contractNoticeSent && !status.contractAccepted ? status.effectiveAt : null;
  const formattedEffectiveAt = effectiveAt
    ? intlStore.formatDescriptiveShortDate(new Date(effectiveAt), { timeZone: "UTC" })
    : null;
  const description = formattedEffectiveAt
    ? status.isSystemAdministrator
      ? SUBSCRIPTION_MOVE
        ? t("LegalUpdateAlert.moveDescription", {
            date: formattedEffectiveAt,
          })
        : t("LegalUpdateAlert.adminDescription", {
            date: formattedEffectiveAt,
          })
      : t("LegalUpdateAlert.memberDescription", {
          date: formattedEffectiveAt,
        })
    : null;
  const contractModel =
    description || status.subscriptionMove
      ? {
          title: t("LegalUpdateAlert.contractTitle"),
          action: t("LegalUpdateAlert.contractReview"),
          description,
        }
      : null;
  if (!contractModel) return null;

  const isWarning = status.mustAccept;
  const AlertIcon = isWarning ? AlertCircle : Info;

  return (
    <SidebarGroup className="pb-0" role="status">
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className={cn(
                "h-auto min-h-12 items-start gap-2.5 border px-3 py-2.5 group-data-[collapsible=icon]:items-center",
                isWarning
                  ? "border-warning/30 bg-warning/10 text-warning-soft-foreground hover:bg-warning/15 hover:text-warning-soft-foreground"
                  : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary",
              )}
              tooltip={contractModel.title}
            >
              <IntlLink
                aria-label={`${contractModel.title}: ${[contractModel.description, contractModel.action].filter(Boolean).join(" ")}`}
                href="/legal-update"
                onClick={onNavigate}
              >
                <AlertIcon className="mt-0.5 shrink-0 group-data-[collapsible=icon]:mt-0" />

                <span className="flex min-w-0 flex-1 flex-col gap-1 whitespace-normal group-data-[collapsible=icon]:hidden">
                  <span className="text-xs font-semibold leading-4 whitespace-normal">{contractModel.title}</span>

                  {contractModel.description ? (
                    <span className="text-micro leading-4 whitespace-normal opacity-90">
                      {contractModel.description}
                    </span>
                  ) : null}

                  <span className="mt-0.5 inline-flex items-center gap-1 text-micro font-medium">
                    {contractModel.action}

                    <ArrowRight className="size-3" />
                  </span>
                </span>
              </IntlLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
