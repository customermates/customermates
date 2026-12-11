import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";

import { CustomErrorCode } from "@/core/validation/validation.types";

const SINGLE_LINE = /^[^\p{Cc}\u2028\u2029]*$/u;

export const SendContactInquirySchema = z.object({
  name: z.string().trim().min(1).max(200).regex(SINGLE_LINE),
  email: z.email().max(320),
  company: z.string().trim().max(200).regex(SINGLE_LINE).optional(),
  message: z.string().trim().min(10).max(5000),
  privacyAcknowledged: z
    .boolean()
    .refine((value) => value, { params: { error: CustomErrorCode.privacyAcknowledgementRequired } }),
});

export type SendContactInquiryData = Data<typeof SendContactInquirySchema>;
