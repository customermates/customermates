import { AppError, AppErrorCode } from "./app-error";

export class InvalidJsonBodyError extends AppError {
  constructor() {
    super("Invalid JSON body", 400, AppErrorCode.invalidJsonBody);
  }
}
