import type { NextRequest } from "next/server";

import { NextResponse } from "next/server";

import { getUpsertAutomationRuleInteractor } from "@/core/di";
import { handleError, interactorFailureResponse } from "@/core/api/structured-interactor-handler";
import { mapRequestJsonError } from "@/core/api/request-json-error";

const NO_RULE_ID = "";

export async function POST(request: NextRequest) {
  try {
    const data = await request.json().catch(mapRequestJsonError);
    const result = await getUpsertAutomationRuleInteractor().invoke({ ...data, id: data?.id ?? NO_RULE_ID });
    if (!result.ok) return interactorFailureResponse(result.error);
    return NextResponse.json(result.data);
  } catch (error) {
    return handleError(error);
  }
}
