import type { TableColumn } from "@/core/base/base-data-view.store";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type {
  CorrectOperatorSubscriptionSnapshotData,
  DeleteOperatorWorkspaceData,
  UpdateOperatorSubscriptionTermsData,
  UpdateHostedAiEnterpriseAllowanceData,
  UpdateEnterpriseFileStorageData,
  UpdateOperatorWorkspaceTagsData,
} from "@/ee/operator/operator.schema";
import type { OperatorWorkspaceRowDto } from "@/ee/operator/operator-lists.schema";

import { getOperatorWorkspacesAction } from "../../actions";
import { correctOperatorSubscriptionSnapshotAction } from "../../users/actions";
import {
  deleteOperatorWorkspaceAction,
  updateOperatorEnterpriseAllowanceAction,
  updateOperatorEnterpriseFileStorageAction,
  updateOperatorSubscriptionTermsAction,
  updateOperatorWorkspaceTagsAction,
} from "../../workspaces/actions";
import { OperatorListStore } from "../operator-list.store";

import { actionData } from "@/core/utils/action-data";

export class OperatorWorkspacesStore extends OperatorListStore<OperatorWorkspaceRowDto> {
  get columnsDefinition(): TableColumn[] {
    return [
      { uid: "name", label: this.t("Common.table.columns.workspace") },
      { uid: "owner" },
      { uid: "plan" },
      { uid: "subscription" },
      { uid: "tags" },
      { uid: "members" },
      { uid: "allowance" },
      { uid: "adProvider" },
      { uid: "signupSource" },
      { uid: "firstValue" },
      { uid: "trialEnd" },
      { uid: "createdAt", sortable: true },
    ];
  }

  correctSubscription = (data: CorrectOperatorSubscriptionSnapshotData): Promise<boolean> =>
    this.runUpdate(() => correctOperatorSubscriptionSnapshotAction(data));

  updateEnterpriseAllowance = (data: UpdateHostedAiEnterpriseAllowanceData): Promise<boolean> =>
    this.runUpdate(() => updateOperatorEnterpriseAllowanceAction(data));

  updateEnterpriseFileStorage = (data: UpdateEnterpriseFileStorageData): Promise<boolean> =>
    this.runUpdate(() => updateOperatorEnterpriseFileStorageAction(data));

  deleteWorkspace = (data: DeleteOperatorWorkspaceData): Promise<boolean> =>
    this.runUpdate(() => deleteOperatorWorkspaceAction(data));

  updateSubscriptionTerms = (data: UpdateOperatorSubscriptionTermsData): Promise<boolean> =>
    this.runUpdate(() => updateOperatorSubscriptionTermsAction(data));

  updateTags = (data: UpdateOperatorWorkspaceTagsData): Promise<boolean> =>
    this.runUpdate(() => updateOperatorWorkspaceTagsAction(data));

  protected async refreshAction(params?: GetQueryParams) {
    return actionData(getOperatorWorkspacesAction(params));
  }
}
