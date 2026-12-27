"use client";

import type { WorkspaceLeaveRefusal } from "@/features/workspace/member-removal-refusal";
import type { WorkspaceDeleteRefusal } from "@/features/workspace/workspace-deletion-refusal";

import { useState } from "react";
import { useTranslations } from "next-intl";

import {
  DeleteWorkspaceButton,
  DeleteWorkspaceDialog,
  DeleteWorkspaceReason,
} from "@/app/components/workspaces/delete-workspace-dialog";
import {
  LeaveWorkspaceButton,
  LeaveWorkspaceDialog,
  LeaveWorkspaceReason,
} from "@/app/components/workspaces/leave-workspace-dialog";
import { fieldHintId } from "@/components/forms/field-ids";
import { SettingsPanel, SettingsPanelMessage, SettingsPanelSetting } from "@/components/shared/settings-panel";

type Props = {
  deleteRefusal: WorkspaceDeleteRefusal | null;
  isAdmin: boolean;
  leaveRefusal: WorkspaceLeaveRefusal | null;
  workspaceName: string;
};

const PANEL_ID = "settings-general-leave-or-delete";
const LEAVE_HINT_ID = fieldHintId("settings-general-leave");
const DELETE_HINT_ID = fieldHintId("settings-general-delete");

export function LeaveOrDeleteSetting({ deleteRefusal, isAdmin, leaveRefusal, workspaceName }: Props) {
  const t = useTranslations();
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const leave = (
    <>
      <LeaveWorkspaceButton
        describedBy={LEAVE_HINT_ID}
        id="settings-general-leave"
        label={t("Workspaces.leave")}
        refusal={leaveRefusal}
        variant="destructiveOutline"
        onClick={() => setConfirmingLeave(true)}
      />

      <LeaveWorkspaceReason className="basis-full" id="settings-general-leave" refusal={leaveRefusal} />
    </>
  );

  return (
    <>
      {isAdmin ? (
        <SettingsPanel
          description={t("Workspaces.leaveOrDelete.description")}
          id={PANEL_ID}
          title={t("Workspaces.leaveOrDelete.title")}
        >
          <SettingsPanelSetting
            hint={t("Workspaces.leaveDescription")}
            hintId={LEAVE_HINT_ID}
            label={t("Workspaces.leave")}
          >
            {leave}
          </SettingsPanelSetting>

          <SettingsPanelSetting
            hint={t("Workspaces.deleteDescription")}
            hintId={DELETE_HINT_ID}
            label={t("Workspaces.delete")}
          >
            <DeleteWorkspaceButton
              describedBy={DELETE_HINT_ID}
              id="settings-general-delete"
              refusal={deleteRefusal}
              variant="destructiveOutline"
              onClick={() => setConfirmingDelete(true)}
            />

            <DeleteWorkspaceReason className="basis-full" id="settings-general-delete" refusal={deleteRefusal} />
          </SettingsPanelSetting>
        </SettingsPanel>
      ) : (
        <SettingsPanel id={PANEL_ID} title={t("Workspaces.leave")}>
          <SettingsPanelMessage>
            <span className="min-w-0 flex-1 basis-56" id={LEAVE_HINT_ID}>
              {t("Workspaces.leaveDescription")}
            </span>

            {leave}
          </SettingsPanelMessage>
        </SettingsPanel>
      )}

      <LeaveWorkspaceDialog
        anchorScope="settings-general-leave-confirm"
        name={workspaceName}
        open={confirmingLeave}
        onClose={() => setConfirmingLeave(false)}
      />

      <DeleteWorkspaceDialog
        anchorScope="settings-general-delete-confirm"
        name={workspaceName}
        open={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
      />
    </>
  );
}
