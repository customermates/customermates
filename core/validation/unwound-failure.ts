import type { InteractorFailure, InteractorFailureKind } from "./interactor-outcome";

import { failureUnwindCause } from "./failure-unwind";
import {
  fail,
  failAuthentication,
  failAuthorization,
  failConflict,
  failNotFound,
  failRateLimit,
  failUnavailable,
} from "./interactor-failure-server";

const FAIL_BY_KIND: Record<InteractorFailureKind, typeof fail> = {
  validation: fail,
  authentication: failAuthentication,
  authorization: failAuthorization,
  not_found: failNotFound,
  conflict: failConflict,
  rate_limit: failRateLimit,
  unavailable: failUnavailable,
};

export function unwoundFailure(error: unknown): Promise<InteractorFailure> {
  const cause = failureUnwindCause(error);
  if (!cause) throw error;
  return FAIL_BY_KIND[cause.failureKind](cause.code, cause.path, cause.values);
}
