import type { NextRequest } from "next/server";

import { NextResponse } from "next/server";

import { getGetRoutineByIdInteractor } from "@/core/di";
import { handleError, interactorFailureResponse } from "@/core/api/structured-interactor-handler";
import { mapRequestJsonError } from "@/core/api/request-json-error";

import { routinesOnThisEditionRefusal } from "../routines-edition";

export async function POST(request: NextRequest) {
  try {
    const data = await request.json().catch(mapRequestJsonError);
    const refusal = await routinesOnThisEditionRefusal();
    if (refusal) return refusal;
    const result = await getGetRoutineByIdInteractor().invoke(data);
    if (!result.ok) return interactorFailureResponse(result.error);
    return NextResponse.json(result.data);
  } catch (error) {
    return handleError(error);
  }
}
