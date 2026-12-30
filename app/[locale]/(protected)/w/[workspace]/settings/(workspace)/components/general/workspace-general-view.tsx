"use client";

import type { WorkspaceLeaveRefusal } from "@/features/workspace/member-removal-refusal";
import type { WorkspaceDeleteRefusal } from "@/features/workspace/workspace-deletion-refusal";
import type { WorkspaceSummary } from "@/features/workspace/workspace.schema";
import type { PublicLinkSettings } from "@/features/public-link/public-link-settings.schema";
import type { RecordConfirmationSettings } from "@/features/record-confirmation/record-confirmation.schema";
import type { WorkspaceBrand } from "@/features/workspace-brand/workspace-brand.schema";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { WorkspaceAvatar } from "@/app/components/workspaces/workspace-avatar";
import { AppForm } from "@/components/forms/form-context";
import { FormInput } from "@/components/forms/form-input";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { Alert } from "@/components/shared/alert";
import { SettingsPanel, SettingsPanelField, SettingsPanelRow } from "@/components/shared/settings-panel";
import { useRootStore } from "@/core/stores/root-store.provider";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { WORKSPACE_PATH_SEGMENT } from "@/core/navigation/workspace-paths";
import { WORKSPACE_NAME_MAX_LENGTH } from "@/features/workspace/workspace.schema";
import { WORKSPACE_SLUG_MAX_LENGTH } from "@/features/workspace/workspace-slug";
import { workspaceDisplayName } from "@/features/workspace/workspace-display-name";

import { BrandingSetting } from "./branding-setting";
import { LeaveOrDeleteSetting } from "./leave-or-delete-setting";
import { PublicLinksSetting } from "./public-links-setting";
import { RecordConfirmationSetting } from "./record-confirmation-setting";

type Props = {
  brand?: WorkspaceBrand | null;
  confirmation?: RecordConfirmationSettings | null;
  deleteRefusal: WorkspaceDeleteRefusal | null;
  leaveRefusal: WorkspaceLeaveRefusal | null;
  needsPasskeys?: boolean;
  publicLinks?: PublicLinkSettings | null;
  workspace: WorkspaceSummary;
};

const WorkspaceGeneralViewContent = observer((props: Props) => {
  const { brand, confirmation, deleteRefusal, leaveRefusal, needsPasskeys, publicLinks, workspace } = props;
  const t = useTranslations();
  const { appMode, workspaceGeneralStore: store, workspacesStore } = useRootStore();

  const accentColor = brand?.accentColor ?? "";

  useState(() => {
    store.onInitOrRefresh({ name: workspace.name ?? "", slug: workspace.slug, accentColor });
  });

  useEffect(
    () => store.onInitOrRefresh({ name: workspace.name ?? "", slug: workspace.slug, accentColor }),
    [store, workspace.name, workspace.slug, accentColor],
  );

  const demo = appMode === "demo";
  const name = workspaceDisplayName(store.savedState.name, t("Workspaces.fallbackName"));
  const editable = store.canManage && !store.isReadOnly && !demo;
  const unnamed = !store.savedState.name.trim();
  const workspacePath = `/${WORKSPACE_PATH_SEGMENT}/${store.form.slug || store.savedState.slug}`;

  return (
    <>
      <AppForm store={store}>
        <SettingsPanel
          description={t("Workspaces.generalDescription")}
          id="settings-general-workspace"
          title={t("SettingsNav.workspace")}
        >
          <SettingsPanelRow>
            <WorkspaceAvatar
              companyId={workspace.companyId}
              logoUrl={(workspacesStore.current ?? workspace).logoUrl}
              name={name}
              size="xl"
            />

            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{name}</span>

              {workspace.activeMemberCount === null ? null : (
                <span className="text-sm text-subdued">
                  {t("Workspaces.memberCount", { count: workspace.activeMemberCount })}
                </span>
              )}
            </div>
          </SettingsPanelRow>

          <SettingsPanelField className="space-y-3">
            {unnamed && editable ? (
              <Alert
                description={t("Workspaces.unnamedPrompt.description")}
                id="settings-general-unnamed"
                role="note"
                title={t("Workspaces.unnamedPrompt.title")}
              />
            ) : null}

            <FormInput
              description={editable ? t("Workspaces.nameDescription") : t("Workspaces.renameReadOnly")}
              id="name"
              inputId="settings-general-name"
              label={t("Workspaces.nameLabel")}
              maxLength={WORKSPACE_NAME_MAX_LENGTH}
              readOnly={!editable}
              required={editable}
            />
          </SettingsPanelField>

          <SettingsPanelField>
            <FormInput
              autoCapitalize="none"
              autoComplete="off"
              description={
                editable
                  ? t("Workspaces.slugDescription", { path: workspacePath })
                  : t("Workspaces.slugReadOnly", { path: workspacePath })
              }
              id="slug"
              inputId="settings-general-slug"
              label={t("Workspaces.slugLabel")}
              maxLength={WORKSPACE_SLUG_MAX_LENGTH}
              readOnly={!editable}
              required={editable}
              spellCheck={false}
            />
          </SettingsPanelField>
        </SettingsPanel>

        {publicLinks && !demo ? <PublicLinksSetting editable={editable} initial={publicLinks} /> : null}

        {brand && !demo ? <BrandingSetting editable={editable} initial={brand} workspaceName={name} /> : null}

        <UnsavedChangesBar anchorScope="settings-general" editable={editable} placement="sticky" store={store} />
      </AppForm>

      {confirmation && !demo ? (
        <RecordConfirmationSetting editable={editable} initial={confirmation} needsPasskeys={needsPasskeys} />
      ) : null}

      {demo ? null : (
        <LeaveOrDeleteSetting
          deleteRefusal={deleteRefusal}
          isAdmin={workspace.isAdmin}
          leaveRefusal={leaveRefusal}
          workspaceName={name}
        />
      )}
    </>
  );
});

export const WorkspaceGeneralView = serverRenderedClient(WorkspaceGeneralViewContent);
