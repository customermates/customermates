"use server";

import type { AcceptLegalDocumentsData } from "@/features/legal/accept-legal-documents.interactor";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { getAcceptLegalDocumentsInteractor } from "@/core/di";
import { WorkspaceChangedError } from "@/core/errors/workspace-changed-error";
import { WORKSPACE_LANDING_PATH } from "@/core/navigation/workspace-paths";
import { serializeResult } from "@/core/utils/action-result";
import { appRedirectHref, requestWorkspaceSlug } from "@/features/auth/next/app-redirect";

export async function acceptLegalDocumentsAction(data: AcceptLegalDocumentsData) {
  if (!(await requestWorkspaceSlug())) throw new WorkspaceChangedError();

  const result = await serializeResult(getAcceptLegalDocumentsInteractor().invoke(data));
  if (result.ok) {
    refresh();
    redirect(await appRedirectHref(WORKSPACE_LANDING_PATH));
  }
  return result;
}
