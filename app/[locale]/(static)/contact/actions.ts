"use server";

import type { SendContactInquiryData } from "@/features/contact/send-contact-inquiry.schema";

import { getSendContactInquiryInteractor } from "@/core/di";
import { visitorKey } from "@/core/network/visitor-key";
import { refuseBots } from "@/core/security/bot-check";
import { serializeResult } from "@/core/utils/action-result";

export async function sendContactInquiryAction(data: SendContactInquiryData) {
  const refused = await refuseBots();
  if (refused) return refused;

  return serializeResult(getSendContactInquiryInteractor().invoke(data, await visitorKey()));
}
