import { describe, expect, it } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

import { RecordActivitiesInputSchema, RecordActivityFilterSchema } from "../record-activities.schema";

const EVERY_PROVIDER = Object.values(MessagingProvider);

describe("the record activity provider filter", () => {
  it("accepts every provider in one filter", () => {
    expect(RecordActivityFilterSchema.safeParse({ kind: "provider", operator: "in", values: EVERY_PROVIDER }).success).toBe(
      true,
    );
  });

  it("accepts every provider as the providers argument", () => {
    expect(RecordActivitiesInputSchema.safeParse({ scope: {}, providers: EVERY_PROVIDER }).success).toBe(true);
  });

  it("still refuses a list longer than the providers there are", () => {
    expect(
      RecordActivitiesInputSchema.safeParse({ scope: {}, providers: [...EVERY_PROVIDER, EVERY_PROVIDER[0]] }).success,
    ).toBe(false);
  });
});
