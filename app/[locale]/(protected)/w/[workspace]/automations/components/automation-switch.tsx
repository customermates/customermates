"use client";

import type { AutomationListItemDto } from "@/features/automation-rules/automations-list.schema";
import type { AutomationsStore } from "./automations.store";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { Switch } from "@/components/ui/switch";
import { runUserAction } from "@/core/errors/report-application-error";

type Props = {
  allowed: boolean;
  item: AutomationListItemDto;
  store: AutomationsStore;
};

export const AutomationSwitch = observer(function AutomationSwitch({ allowed, item, store }: Props) {
  const t = useTranslations();
  return (
    <Switch
      aria-label={t("AutomationRules.active", { name: item.name })}
      checked={item.enabled}
      data-automation-switch={item.id}
      disabled={!allowed}
      pending={store.pending.has(item.id)}
      onCheckedChange={(enabled) => runUserAction(() => store.toggle(item, enabled))}
    />
  );
});
