"use client";

import type { PublicLinkSettings } from "@/features/public-link/public-link-settings.schema";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { fieldHintId } from "@/components/forms/field-ids";
import { SettingsPanel, SettingsPanelSetting } from "@/components/shared/settings-panel";
import { Switch } from "@/components/ui/switch";
import { runUserAction } from "@/core/errors/report-application-error";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

import { setPublicLinksAllowedAction } from "../../actions";

type Props = { editable: boolean; initial: PublicLinkSettings };

const SWITCH_ID = "settings-general-public-links";

export function PublicLinksSetting({ editable, initial }: Props) {
  const t = useTranslations();
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState(false);

  const change = (allowPublicLinks: boolean) =>
    runUserAction(async () => {
      setSaving(true);
      try {
        const result = await setPublicLinksAllowedAction({ allowPublicLinks });
        if (!result.ok) {
          toastZodErrorTree(result.error);
          return;
        }
        setSettings(result.data);
        toast.success(allowPublicLinks ? t("Workspaces.publicLinks.allowed") : t("Workspaces.publicLinks.blocked"));
      } finally {
        setSaving(false);
      }
    });

  return (
    <SettingsPanel
      description={t("Workspaces.publicLinks.description")}
      id="settings-general-public-links-panel"
      title={t("RoleModal.resources.publicLinks")}
    >
      <SettingsPanelSetting
        hint={
          settings.allowPublicLinks
            ? t("Workspaces.publicLinks.activeCount", { count: settings.activeLinkCount })
            : t("Workspaces.publicLinks.offCount", { count: settings.activeLinkCount })
        }
        htmlFor={SWITCH_ID}
        label={t("Workspaces.publicLinks.title")}
      >
        <Switch
          aria-describedby={fieldHintId(SWITCH_ID)}
          checked={settings.allowPublicLinks}
          disabled={!editable}
          id={SWITCH_ID}
          pending={saving}
          onCheckedChange={change}
        />
      </SettingsPanelSetting>
    </SettingsPanel>
  );
}
