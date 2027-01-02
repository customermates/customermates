"use client";

import type {
  RecordConfirmationRule,
  RecordConfirmationSettings,
} from "@/features/record-confirmation/record-confirmation.schema";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { AppChip } from "@/components/chip/app-chip";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { useModalRegistration } from "@/components/modal/use-modal-registration";
import { focusSettingsPanelRow } from "@/components/shared/focus-settings-panel-row";
import {
  SettingsPanel,
  SettingsPanelAddButton,
  SettingsPanelAddRow,
  SettingsPanelMessage,
  SettingsPanelRow,
} from "@/components/shared/settings-panel";
import { Button } from "@/components/ui/button";
import { toChipColor } from "@/constants/chip-colors";
import { useRootStore } from "@/core/stores/root-store.provider";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { CustomErrorCode } from "@/core/validation/validation.types";
import {
  confirmableChoice,
  confirmableChoiceName,
  offeredLists,
} from "@/features/record-confirmation/confirmable-lists";

import { removeRecordConfirmationRuleAction } from "../../actions";
import { RecordConfirmationModal } from "./record-confirmation-modal";
import { RecordConfirmationModalStore } from "./record-confirmation-modal.store";

const PANEL_ID = "settings-general-confirmation";

type Props = { editable: boolean; initial: RecordConfirmationSettings; needsPasskeys?: boolean };

export function RecordConfirmationSetting({ editable, initial, needsPasskeys = false }: Props) {
  const t = useTranslations();
  const rootStore = useRootStore();
  const { showConfirmation } = useDeleteConfirmation();
  const { lists } = initial;
  const offered = offeredLists(lists);
  const [rules, setRules] = useState(initial.rules);
  const [modalStore] = useState(
    () => new RecordConfirmationModalStore(rootStore, offered, (rule) => setRules((current) => [...current, rule])),
  );
  useModalRegistration(modalStore);

  function remove({ id }: RecordConfirmationRule, name: string, index: number) {
    showConfirmation({
      title: t("RecordConfirmation.removeTitle"),
      message: t("RecordConfirmation.removeDescription", { name }),
      confirmLabel: t("Common.actions.remove"),
      successKey: "RecordConfirmation.removed",
      focusAfterConfirm: () => focusSettingsPanelRow(PANEL_ID, "[data-record-confirmation]", index),
      onConfirm: async () => {
        let result = await removeRecordConfirmationRuleAction({ id });
        if (!result.ok && result.code === CustomErrorCode.recordConfirmationRequired) {
          if (!(await rootStore.passkeyConfirmationStore.request("removeProtection"))) {
            rootStore.deleteConfirmationModalStore.close();
            return false;
          }
          result = await removeRecordConfirmationRuleAction({ id });
        }
        if (!result.ok) {
          toastZodErrorTree(result.error);
          return false;
        }
        setRules((current) => current.filter((rule) => rule.id !== id));
        return true;
      },
    });
  }

  const rows = rules.flatMap((rule) => {
    const choice = confirmableChoice(lists, rule);
    if (!choice) return [];
    const name = confirmableChoiceName(choice);
    return [{ rule, choice, name: choice.field.archived ? `${name} · ${t("Trash.inTrash")}` : name }];
  });

  return (
    <SettingsPanel
      description={t("RecordConfirmation.description")}
      id={PANEL_ID}
      title={t("RecordConfirmation.title")}
    >
      {rows.length ? (
        rows.map(({ rule, choice, name }, index) => (
          <SettingsPanelRow key={rule.id} data-record-confirmation={rule.id}>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-medium">{choice.list.label}</span>

              <span className="text-muted-foreground">{choice.field.label}</span>

              <AppChip variant={toChipColor(choice.option.color)}>{choice.option.label}</AppChip>

              {choice.field.archived ? <span className="text-muted-foreground">{t("Trash.inTrash")}</span> : null}
            </span>

            {editable ? (
              <Button
                aria-label={t("RecordConfirmation.removeNamed", { name })}
                size="sm"
                variant="secondary"
                onClick={() => remove(rule, name, index)}
              >
                {t("Common.actions.remove")}
              </Button>
            ) : null}
          </SettingsPanelRow>
        ))
      ) : (
        <SettingsPanelMessage>{t("RecordConfirmation.empty")}</SettingsPanelMessage>
      )}

      {editable && offered.length ? (
        <SettingsPanelAddRow>
          <SettingsPanelAddButton
            hint={t("RecordConfirmation.addHint")}
            id="settings-general-confirmation-add"
            label={t("RecordConfirmation.add")}
            onClick={modalStore.add}
          />
        </SettingsPanelAddRow>
      ) : null}

      <RecordConfirmationModal lists={offered} needsPasskeys={needsPasskeys} store={modalStore} />
    </SettingsPanel>
  );
}
