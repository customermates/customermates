"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { RecordModelView } from "@/features/records/record-model.schema";
import type { ConfigureGraphAccounts } from "./configure-graph";

import { useTranslations } from "next-intl";
import { Cable, Link2 } from "lucide-react";

import { MESSAGING_UPSELL_PLAN } from "@/app/components/upsell/plan-upsell-highlights";
import { AppChip } from "@/components/chip/app-chip";
import { recordTypeIcon } from "@/components/records/record-type-icon";
import { Button } from "@/components/ui/button";
import { billingHref, settingsHref } from "@/core/navigation/settings-routes";
import { cn } from "@/core/utils/cn";
import { IntlLink } from "@/i18n/navigation";

import { configureConnectedLists, configureCounts, configureLists, configureParentId } from "./configure-model";

type Props = {
  model: RecordModelView;
  accounts: ConfigureGraphAccounts;
  onSelectList: (typeId: string) => void;
};

function OverviewRow({
  icon: Icon,
  name,
  badge,
  count,
  detail,
  href,
  onOpen,
}: {
  icon: LucideIcon;
  name: string;
  badge?: ReactNode;
  count?: string;
  detail?: ReactNode;
  href: string;
  onOpen?: () => void;
}) {
  return (
    <Button
      asChild
      className="h-auto min-h-10 w-full items-start justify-start gap-2.5 p-2 text-left font-normal whitespace-normal"
      variant="ghost"
    >
      <IntlLink
        href={href}
        onClick={(event) => {
          if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          onOpen();
        }}
      >
        <Icon aria-hidden="true" className="mt-0.5" />

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate font-medium" data-configure-list-name="">
              {name}
            </span>

            {badge}

            {count && <span className="ms-auto shrink-0 text-xs text-muted-foreground">{count}</span>}
          </span>

          {detail && <span className="line-clamp-3 text-xs wrap-anywhere text-muted-foreground">{detail}</span>}
        </span>
      </IntlLink>
    </Button>
  );
}

function AccountsRow({ accounts }: { accounts: ConfigureGraphAccounts }) {
  const t = useTranslations();
  if (accounts.state === "unavailable") return null;
  const connected = accounts.state === "available" ? accounts.accounts.length : 0;
  if (connected > 0) {
    return (
      <OverviewRow
        count={`${connected} ${t("RecordModel.graph.accountUnit", { count: connected })}`}
        href={settingsHref("connections")}
        icon={Cable}
        name={t("RecordModel.graph.accounts")}
      />
    );
  }
  const locked = accounts.state === "locked";
  return (
    <OverviewRow
      detail={t("RecordModel.graph.connectDescription")}
      href={locked ? billingHref(MESSAGING_UPSELL_PLAN) : settingsHref("connections")}
      icon={Cable}
      name={locked ? t("MessagingUpsell.cta") : t("RecordModel.graph.connectTitle")}
    />
  );
}

export function ConfigureLists({ model, accounts, onSelectList }: Props) {
  const t = useTranslations();
  return (
    <nav
      aria-label={t("RecordModel.configure")}
      className="min-h-0 flex-1 overflow-y-auto px-2 pt-3 pb-[calc(0.75rem+var(--safe-bottom))]"
      data-configure-lists=""
    >
      <ul>
        {configureLists(model).map((type) => {
          const connected = configureConnectedLists(model, type.id);
          return (
            <li
              key={type.id}
              className={cn("rounded-lg", configureParentId(model, type) && "ps-6")}
              data-configure-list={type.id}
              data-focus-target={`list:${type.id}`}
            >
              <OverviewRow
                badge={
                  !type.navigationVisible &&
                  !type.embedded && (
                    <AppChip className="shrink-0" variant="secondary">
                      {t("RecordModel.hiddenList")}
                    </AppChip>
                  )
                }
                count={t("RecordModel.fieldCount", { count: configureCounts(model, type.id).fields })}
                detail={
                  connected.length > 0 && (
                    <>
                      <Link2 aria-hidden="true" className="me-1.5 inline size-3 align-[-0.125em]" />

                      <span className="sr-only">{t("RecordModel.relationships")} </span>

                      {connected.map((list) => list.pluralLabel).join(", ")}
                    </>
                  )
                }
                href={`/configure?typeId=${type.id}`}
                icon={recordTypeIcon(type.icon)}
                name={type.pluralLabel}
                onOpen={() => onSelectList(type.id)}
              />
            </li>
          );
        })}
      </ul>

      <AccountsRow accounts={accounts} />
    </nav>
  );
}
