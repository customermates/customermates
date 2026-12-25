import type { RootStore } from "@/core/stores/root.store";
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

import { action, makeObservable } from "mobx";

import { getOperatorWorkspacesAction } from "../../actions";
import { correctOperatorSubscriptionSnapshotAction } from "../../users/actions";
import {
  deleteOperatorWorkspaceAction,
  updateOperatorEnterpriseAllowanceAction,
  updateOperatorEnterpriseFileStorageAction,
  updateOperatorSubscriptionTermsAction,
  updateOperatorWorkspaceTagsAction,
} from "../../workspaces/actions";

import { BaseDataViewStore } from "@/core/base/base-data-view.store";
import { actionData } from "@/core/utils/action-data";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

export class OperatorWorkspacesStore extends BaseDataViewStore<OperatorWorkspaceRowDto> {
  constructor(rootStore: RootStore) {
    super(rootStore);

    makeObservable(this, {
      correctSubscription: action,
      updateEnterpriseAllowance: action,
      deleteWorkspace: action,
      updateSubscriptionTerms: action,
      updateTags: action,
    });
  }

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

  correctSubscription = async (data: CorrectOperatorSubscriptionSnapshotData): Promise<boolean> => {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await correctOperatorSubscriptionSnapshotAction(data);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  };

  updateEnterpriseAllowance = async (data: UpdateHostedAiEnterpriseAllowanceData): Promise<boolean> => {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await updateOperatorEnterpriseAllowanceAction(data);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  };

  updateEnterpriseFileStorage = async (data: UpdateEnterpriseFileStorageData): Promise<boolean> => {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await updateOperatorEnterpriseFileStorageAction(data);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  };

  deleteWorkspace = async (data: DeleteOperatorWorkspaceData): Promise<boolean> => {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await deleteOperatorWorkspaceAction(data);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  };

  updateSubscriptionTerms = async (data: UpdateOperatorSubscriptionTermsData): Promise<boolean> => {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await updateOperatorSubscriptionTermsAction(data);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  };

  updateTags = async (data: UpdateOperatorWorkspaceTagsData): Promise<boolean> => {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await updateOperatorWorkspaceTagsAction(data);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  };

  protected async refreshAction(params?: GetQueryParams) {
    return actionData(getOperatorWorkspacesAction(params));
  }
}
