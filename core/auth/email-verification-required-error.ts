import { AppErrorCode, ForbiddenError } from "@/core/errors/app-errors";
import { hasBrand } from "@/core/errors/error-brand";

const EMAIL_VERIFICATION_REQUIRED_BRAND = Symbol.for("customermates.emailVerificationRequired");

export const EMAIL_VERIFICATION_REQUIRED_MESSAGE =
  "Confirm your email address to keep using this account. Sign in to the app and request a new confirmation code.";

export class EmailVerificationRequiredError extends ForbiddenError {
  constructor() {
    super(EMAIL_VERIFICATION_REQUIRED_MESSAGE, AppErrorCode.inactiveUser);
    (this as Record<symbol, unknown>)[EMAIL_VERIFICATION_REQUIRED_BRAND] = true;
  }

  static [Symbol.hasInstance](value: unknown): value is EmailVerificationRequiredError {
    return hasBrand(value, EMAIL_VERIFICATION_REQUIRED_BRAND);
  }
}
