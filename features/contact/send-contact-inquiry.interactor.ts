import type { EmailService } from "@/features/email/email.service";
import type { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";

import { createElement } from "react";
import { z } from "zod";

import { SendContactInquirySchema, type SendContactInquiryData } from "./send-contact-inquiry.schema";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { failRateLimit, failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { HOUR_MS, MINUTE_MS } from "@/core/utils/date";
import type { Data, Validated } from "@/core/validation/validation.utils";
import ContactInquiry from "@/components/emails/contact-inquiry";
import { DEFAULT_EMAIL_LAYOUT_COPY } from "@/components/emails/base/email-layout-copy";
import { env } from "@/env";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";

export const CONTACT_INQUIRY_LIMITS = {
  perVisitor: { capacity: 3, windowMs: 10 * MINUTE_MS },
  overall: { capacity: 30, windowMs: HOUR_MS },
} as const;

const OVERALL_KEY = "contact-inquiries";

const InvocationSchema = SendContactInquirySchema.extend({ visitor: z.string().nullable() });
type SendContactInquiryInvocation = Data<typeof InvocationSchema>;

export type ContactInquiryLimiters = { perVisitor: TokenBucketRateLimiter; overall: TokenBucketRateLimiter };

@SystemInteractor
export class SendContactInquiryInteractor {
  constructor(
    private readonly emailService: EmailService,
    private readonly limiters: ContactInquiryLimiters,
  ) {}

  async invoke(data: SendContactInquiryData, visitor: string | null): Validated<SendContactInquiryData> {
    return this.send({ ...data, visitor });
  }

  @Validate(InvocationSchema)
  @ValidateOutput(SendContactInquirySchema)
  private async send(data: SendContactInquiryInvocation): Validated<SendContactInquiryData> {
    const { visitor, ...inquiry } = data;
    const visitorAllowed = visitor === null || this.limiters.perVisitor.admit(visitor).allowed;
    if (!visitorAllowed || !this.limiters.overall.admit(OVERALL_KEY).allowed)
      return failRateLimit(CustomErrorCode.tooManyRequests);

    const sent = await this.emailService.send({
      to: env.RESEND_OPERATOR_EMAIL,
      replyTo: inquiry.email,
      subject: `Contact inquiry from ${inquiry.name}`,
      kind: "contact-inquiry",
      subjectIsPrivate: true,
      react: createElement(ContactInquiry, {
        name: inquiry.name,
        email: inquiry.email,
        company: inquiry.company,
        layoutCopy: DEFAULT_EMAIL_LAYOUT_COPY,
        locale: DEFAULT_LOCALE,
        message: inquiry.message,
      }),
    });
    if (!sent) return failUnavailable(CustomErrorCode.contactInquiryNotDelivered);

    return { ok: true as const, data: inquiry };
  }
}
