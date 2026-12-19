"use client";

import type { SaveWorkspaceBrandData, WorkspaceBrand } from "@/features/workspace-brand/workspace-brand.schema";

import { observer } from "mobx-react-lite";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { FormAccentColor } from "@/components/forms/form-accent-color";
import { BrandImageField } from "@/components/forms/brand-image-field";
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
    <section
      aria-labelledby="settings-general-branding-title"
      className="flex flex-col gap-2"
      id="settings-general-branding"
    >
      <div className="flex flex-col gap-4 rounded-md border border-border p-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-sm font-medium" id="settings-general-branding-title">
            {t("Workspaces.branding.title")}
          </h2>

          <span className="text-sm text-subdued">{t("Workspaces.branding.description")}</span>
        </div>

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

        <FormAccentColor
          editable={editable}
          id="accentColor"
          idPrefix="settings-general-branding-accent"
          label={t("Workspaces.branding.accentLabel")}
        />
      </div>
    </section>
  );
});
