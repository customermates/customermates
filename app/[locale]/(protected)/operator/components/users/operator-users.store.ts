import type { TableColumn } from "@/core/base/base-data-view.store";
import type { GetQueryParams } from "@/core/base/base-get.schema";
import type {
  CreateAgentCreditAdjustmentData,
  ResetOperatorUserCreditsData,
  UpdateOperatorUserPlatformAccessData,
  UpdateOperatorUserStatusData,
} from "@/ee/operator/operator.schema";
import type { OperatorUserRowDto } from "@/ee/operator/operator-lists.schema";

import { getOperatorUsersAction } from "../../actions";
import {
  createOperatorUserCreditAdjustmentAction,
  resetOperatorUserCreditsAction,
  updateOperatorUserPlatformAccessAction,
  updateOperatorUserStatusAction,
} from "../../users/actions";
import { OperatorListStore } from "../operator-list.store";

import { actionData } from "@/core/utils/action-data";

export class OperatorUsersStore extends OperatorListStore<OperatorUserRowDto> {
  get columnsDefinition(): TableColumn[] {
    return [
      { uid: "name" },
      { uid: "email", sortable: true },
      { uid: "workspace" },
      { uid: "tags" },
      { uid: "status", sortable: true },
      { uid: "plan" },
      { uid: "subscription" },
      { uid: "operator" },
      { uid: "lastActiveAt", sortable: true },
      { uid: "createdAt", sortable: true },
      { uid: "adProvider" },
      { uid: "credits" },
    ];
  }

  updateStatus = (data: UpdateOperatorUserStatusData): Promise<boolean> =>
    this.runUpdate(() => updateOperatorUserStatusAction(data));

  updatePlatformAccess = (data: UpdateOperatorUserPlatformAccessData): Promise<boolean> =>
    this.runUpdate(() => updateOperatorUserPlatformAccessAction(data));

  applyCreditCorrection = (data: CreateAgentCreditAdjustmentData): Promise<boolean> =>
    this.runUpdate(() => createOperatorUserCreditAdjustmentAction(data));

  resetCredits = (data: ResetOperatorUserCreditsData): Promise<boolean> =>
    this.runUpdate(() => resetOperatorUserCreditsAction(data));

  protected async refreshAction(params?: GetQueryParams) {
    return actionData(getOperatorUsersAction(params));
  }
}
