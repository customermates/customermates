import type { EmailService } from "@/features/email/email.service";
import type { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";

import { createElement } from "react";

import { SendContactInquirySchema, type SendContactInquiryData } from "./send-contact-inquiry.schema";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { failRateLimit } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { Validated } from "@/core/validation/validation.utils";
import ContactInquiry from "@/components/emails/contact-inquiry";
import { DEFAULT_EMAIL_LAYOUT_COPY } from "@/components/emails/base/email-layout-copy";
import { env } from "@/env";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";

export const CONTACT_INQUIRY_LIMITS = {
  perVisitor: { capacity: 3, windowMs: 10 * 60 * 1000 },
  overall: { capacity: 30, windowMs: 60 * 60 * 1000 },
} as const;

const OVERALL_KEY = "contact-inquiries";

export type ContactInquiryLimiters = { perVisitor: TokenBucketRateLimiter; overall: TokenBucketRateLimiter };

@SystemInteractor
export class SendContactInquiryInteractor {
  constructor(
    private readonly emailService: EmailService,
    private readonly limiters: ContactInquiryLimiters,
  ) {}

  async invoke(data: SendContactInquiryData, visitor: string | null): Validated<SendContactInquiryData> {
    const visitorAllowed = visitor === null || this.limiters.perVisitor.admit(visitor).allowed;
    if (!visitorAllowed || !this.limiters.overall.admit(OVERALL_KEY).allowed)
      return failRateLimit(CustomErrorCode.tooManyRequests);

    return this.send(data);
  }

  @Validate(SendContactInquirySchema)
  @ValidateOutput(SendContactInquirySchema)
  private async send(data: SendContactInquiryData): Validated<SendContactInquiryData> {
    const sent = await this.emailService.send({
      to: env.RESEND_OPERATOR_EMAIL,
      subject: `Contact inquiry from ${data.name}`,
      react: createElement(ContactInquiry, {
        name: data.name,
        email: data.email,
        company: data.company,
        layoutCopy: DEFAULT_EMAIL_LAYOUT_COPY,
        locale: DEFAULT_LOCALE,
        message: data.message,
      }),
    });
    if (!sent) throw new Error("The contact inquiry email was rejected by the mail provider");

    return { ok: true as const, data };
  }
}
