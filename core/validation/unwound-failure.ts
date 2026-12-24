import type { InteractorFailure } from "./validation.utils";

import { failureUnwindCause } from "./failure-unwind";
import {
  fail,
  failAuthorization,
  failConflict,
  failNotFound,
  failRateLimit,
  failUnavailable,
} from "./interactor-failure-server";

export function unwoundFailure(error: unknown): Promise<InteractorFailure> {
  const cause = failureUnwindCause(error);
  if (!cause) throw error;
  switch (cause.failureKind) {
    case "authorization":
      return failAuthorization(cause.code, cause.path, cause.values);
    case "conflict":
      return failConflict(cause.code, cause.path, cause.values);
    case "not_found":
      return failNotFound(cause.code, cause.path, cause.values);
    case "rate_limit":
      return failRateLimit(cause.code, cause.path, cause.values);
    case "unavailable":
      return failUnavailable(cause.code, cause.path, cause.values);
    default:
      return fail(cause.code, cause.path, cause.values);
  }
}
