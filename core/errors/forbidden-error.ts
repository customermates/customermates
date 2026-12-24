import { AppError, AppErrorCode, appErrorDetails } from "./app-error";

type ForbiddenAppErrorCode = AppErrorCode.inactiveUser | AppErrorCode.permissionDenied;

export class ForbiddenError extends AppError {
  constructor(message = "Not authorized", code: ForbiddenAppErrorCode = AppErrorCode.permissionDenied) {
    super(message, 403, code);
  }

  static [Symbol.hasInstance](value: unknown): value is ForbiddenError {
    const code = appErrorDetails(value)?.code;
    return code === AppErrorCode.inactiveUser || code === AppErrorCode.permissionDenied;
  }
}
