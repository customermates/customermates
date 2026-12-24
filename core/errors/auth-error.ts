import { AppError, AppErrorCode, appErrorDetails } from "./app-error";

export class AuthError extends AppError {
  constructor(message = "Not authenticated") {
    super(message, 401, AppErrorCode.unauthenticated);
  }

  static [Symbol.hasInstance](value: unknown): value is AuthError {
    return appErrorDetails(value)?.code === AppErrorCode.unauthenticated;
  }
}
