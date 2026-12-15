import { beforeEach, describe, expect, it, vi } from "vitest";

import { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import { interactorFailureStatus } from "@/core/validation/validation.utils";

vi.mock("@/env", () => ({ env: { RESEND_OPERATOR_EMAIL: "operator@example.test", NODE_ENV: "test" } }));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));
vi.mock("@/components/emails/contact-inquiry", () => ({ default: () => null }));

const { CONTACT_INQUIRY_LIMITS, SendContactInquiryInteractor } = await import("../send-contact-inquiry.interactor");
const { SendContactInquirySchema } = await import("../send-contact-inquiry.schema");

const inquiry = {
  name: "Ada Lovelace",
  email: "ada@example.test",
  message: "Please tell me more about self-hosting.",
  privacyAcknowledged: true,
};

function build(sent = true) {
  const send = vi.fn(() => Promise.resolve(sent));
  const interactor = new SendContactInquiryInteractor({ send } as never, {
    perVisitor: new TokenBucketRateLimiter(
      CONTACT_INQUIRY_LIMITS.perVisitor.capacity,
      CONTACT_INQUIRY_LIMITS.perVisitor.windowMs,
    ),
    overall: new TokenBucketRateLimiter(
      CONTACT_INQUIRY_LIMITS.overall.capacity,
      CONTACT_INQUIRY_LIMITS.overall.windowMs,
    ),
  });
  return { interactor, send };
}

describe("public contact inquiry", () => {
  let built: ReturnType<typeof build>;

  beforeEach(() => {
    built = build();
  });

  it("sends an inquiry", async () => {
    const result = await built.interactor.invoke(inquiry, "visitor-a");

    expect(result.ok).toBe(true);
    expect(built.send).toHaveBeenCalledOnce();
  });

  it("stops sending for one visitor after three inquiries in ten minutes and answers 429", async () => {
    for (let count = 0; count < CONTACT_INQUIRY_LIMITS.perVisitor.capacity; count += 1)
      expect((await built.interactor.invoke(inquiry, "visitor-a")).ok).toBe(true);

    const refused = await built.interactor.invoke(inquiry, "visitor-a");

    expect(!refused.ok && interactorFailureStatus(refused.error)).toBe(429);
    expect(built.send).toHaveBeenCalledTimes(CONTACT_INQUIRY_LIMITS.perVisitor.capacity);
    expect((await built.interactor.invoke(inquiry, "visitor-b")).ok).toBe(true);
  });

  it("stops sending for everyone after thirty inquiries in an hour, however many visitors they claim to be", async () => {
    for (let count = 0; count < CONTACT_INQUIRY_LIMITS.overall.capacity; count += 1)
      expect((await built.interactor.invoke(inquiry, `visitor-${count}`)).ok).toBe(true);

    const refused = await built.interactor.invoke(inquiry, "one-more-visitor");

    expect(!refused.ok && interactorFailureStatus(refused.error)).toBe(429);
    expect(built.send).toHaveBeenCalledTimes(CONTACT_INQUIRY_LIMITS.overall.capacity);
  });

  it("still applies the overall limit when the visitor's address cannot be known", async () => {
    for (let count = 0; count < CONTACT_INQUIRY_LIMITS.overall.capacity; count += 1)
      expect((await built.interactor.invoke(inquiry, null)).ok).toBe(true);

    const refused = await built.interactor.invoke(inquiry, null);

    expect(!refused.ok && interactorFailureStatus(refused.error)).toBe(429);
  });

  it("refuses a name or an address of unbounded length", () => {
    expect(SendContactInquirySchema.safeParse({ ...inquiry, name: "a".repeat(201) }).success).toBe(false);
    expect(SendContactInquirySchema.safeParse({ ...inquiry, email: `${"a".repeat(320)}@example.test` }).success).toBe(
      false,
    );
    expect(SendContactInquirySchema.safeParse(inquiry).success).toBe(true);
  });

  it.each(["Ada\r\nBcc: someone@example.test", "Ada\nLovelace", "Ada\u0000", "Ada Lovelace"])(
    "refuses a name with a line break or control character, which would reach the mail subject: %j",
    async (name) => {
      expect(SendContactInquirySchema.safeParse({ ...inquiry, name }).success).toBe(false);
      expect(SendContactInquirySchema.safeParse({ ...inquiry, company: name }).success).toBe(false);

      const refused = await built.interactor.invoke({ ...inquiry, name }, "visitor-a");
      expect(refused.ok).toBe(false);
      expect(built.send).not.toHaveBeenCalled();
    },
  );

  it("keeps line breaks allowed in the message body", () => {
    expect(SendContactInquirySchema.safeParse({ ...inquiry, message: "First line\nSecond line" }).success).toBe(true);
  });

  it("does not report an inquiry as sent when the mail provider rejected it", async () => {
    const rejected = build(false);

    await expect(rejected.interactor.invoke(inquiry, "visitor-a")).rejects.toThrow("rejected by the mail provider");
  });
});
