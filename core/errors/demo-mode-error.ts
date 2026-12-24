import { AppError, AppErrorCode, appErrorDetails, DEMO_MODE_MESSAGE } from "./app-error";

export class DemoModeError extends AppError {
  constructor() {
    super(DEMO_MODE_MESSAGE, 403, AppErrorCode.demoMode);
  }

  static [Symbol.hasInstance](value: unknown): value is DemoModeError {
    return appErrorDetails(value)?.code === AppErrorCode.demoMode;
  }
}
