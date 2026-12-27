"use client";

import type { SaveWorkspaceBrandData, WorkspaceBrand } from "@/features/workspace-brand/workspace-brand.schema";

import { observer } from "mobx-react-lite";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { FormAccentColor } from "@/components/forms/form-accent-color";
import { BrandImageField } from "@/components/forms/brand-image-field";
import { SettingsPanel, SettingsPanelField } from "@/components/shared/settings-panel";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

import { saveWorkspaceBrandAction } from "../../actions";

type Props = { editable: boolean; initial: WorkspaceBrand; workspaceName: string };

export const BrandingSetting = observer(function BrandingSetting({ editable, initial, workspaceName }: Props) {
  const t = useTranslations();
  const { workspacesStore } = useRootStore();
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl);
  const [saving, setSaving] = useState(false);

  const saveLogo = (data: Pick<SaveWorkspaceBrandData, "logo">) =>
    runUserAction(async () => {
      setSaving(true);
      try {
        const result = await saveWorkspaceBrandAction(data);
        if (!result.ok) {
          toastZodErrorTree(result.error);
          return;
        }
        setLogoUrl(result.data.logoUrl);
        workspacesStore.setCurrentLogo(result.data.logoUrl);
        toast.success(t("Workspaces.branding.saved"));
      } finally {
        setSaving(false);
      }
    });

  return (
    <SettingsPanel
      description={t("Workspaces.branding.description")}
      id="settings-general-branding"
      title={t("Workspaces.branding.title")}
    >
      <SettingsPanelField>
        <BrandImageField
          disabled={!editable || saving}
          emptyLabel={t("Workspaces.branding.logoEmpty")}
          idPrefix="settings-general-branding-logo"
          label={t("Workspaces.branding.logoLabel")}
          name={workspaceName}
          src={logoUrl}
          uploadLabel={t("Workspaces.branding.logoUpload")}
          onPick={(logo) => saveLogo({ logo })}
          onRemove={() => saveLogo({ logo: null })}
        />
      </SettingsPanelField>

      <SettingsPanelField>
        <FormAccentColor
          editable={editable}
          id="accentColor"
          idPrefix="settings-general-branding-accent"
          label={t("Workspaces.branding.accentLabel")}
        />
      </SettingsPanelField>
    </SettingsPanel>
  );
});
