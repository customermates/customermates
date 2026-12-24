import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { zx } from "@/core/validation/validation.utils";

export const SendContactInquirySchema = z.object({
  name: zx.singleLineText(200),
  email: z.email().max(320),
  company: zx.singleLine(200).optional(),
  message: z.string().trim().min(10).max(5000),
  privacyAcknowledged: zx.acceptedCheckbox(CustomErrorCode.privacyAcknowledgementRequired),
});

export type SendContactInquiryData = Data<typeof SendContactInquirySchema>;
