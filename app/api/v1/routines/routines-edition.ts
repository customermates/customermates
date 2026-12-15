import type { NextResponse } from "next/server";

import { interactorFailureResponse } from "@/core/api/structured-interactor-handler";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { env } from "@/env";

export async function routinesOnThisEditionRefusal(): Promise<NextResponse | null> {
  if (env.APP_MODE !== "self-hosted") return null;
  const refusal = await failNotFound(CustomErrorCode.routinesCloudOnly);
  return interactorFailureResponse(refusal.error);
}
