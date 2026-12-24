import type { CustomErrorCode } from "./validation.types";

import { failureTranslator } from "./failure-translator";
import { fillPlaceholders } from "./fill-placeholders";
import { createZodError, type InteractorFailure, type InteractorFailureKind } from "./interactor-outcome";

type FailureValues = Record<string, string | number>;
type FailurePath = Array<string | number>;

const ICU_ARGUMENT = /\{\s*\w+\s*,\s*(?:plural|selectordinal|select|number|date|time)\s*[,}]/u;

async function interactorFailure(
  kind: InteractorFailureKind | null,
  code: CustomErrorCode,
  path: FailurePath,
  values: FailureValues,
): Promise<InteractorFailure> {
  const t = await failureTranslator();
  const text = t.raw(code) as string;
  const message = ICU_ARGUMENT.test(text) ? t(code, values) : fillPlaceholders(text, values);

  return { ok: false, error: createZodError(message, path, { ...values, error: code, ...(kind ? { kind } : {}) }) };
}

export function fail(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure(null, code, path, values);
}

export function failAuthentication(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure("authentication", code, path, values);
}

export function failNotFound(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure("not_found", code, path, values);
}

export function failConflict(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure("conflict", code, path, values);
}

export function failRateLimit(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure("rate_limit", code, path, values);
}

export function failUnavailable(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure("unavailable", code, path, values);
}

export function failAuthorization(code: CustomErrorCode, path: FailurePath = [], values: FailureValues = {}) {
  return interactorFailure("authorization", code, path, values);
}
