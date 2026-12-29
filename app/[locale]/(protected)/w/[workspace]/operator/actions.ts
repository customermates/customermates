"use server";

import type { GetQueryParams } from "@/core/base/base-get.schema";

import {
  getGetAdConversionExportInteractor,
  getGetOperatorAuditLogsInteractor,
  getGetOperatorUsersInteractor,
  getGetOperatorWorkspacesInteractor,
  getGetOperatorWorkspaceTagsInteractor,
  getUploadAdConversionsInteractor,
} from "@/core/di";
import { serializeResult, serializeTypedResult } from "@/core/utils/action-result";
import { unwrapValidated } from "@/core/validation/validation.utils";

export async function getOperatorUsersAction(params?: GetQueryParams) {
  return serializeTypedResult(getGetOperatorUsersInteractor().invoke(params));
}

export async function getOperatorWorkspacesAction(params?: GetQueryParams) {
  return serializeTypedResult(getGetOperatorWorkspacesInteractor().invoke(params));
}

export async function getOperatorAuditAction(params?: GetQueryParams) {
  return serializeTypedResult(getGetOperatorAuditLogsInteractor().invoke(params));
}

export async function getAdConversionExportAction() {
  return unwrapValidated(getGetAdConversionExportInteractor().invoke());
}

export async function uploadAdConversionsAction() {
  return serializeResult(getUploadAdConversionsInteractor().invoke());
}

export async function getOperatorWorkspaceTagsAction() {
  return unwrapValidated(getGetOperatorWorkspaceTagsInteractor().invoke());
}
