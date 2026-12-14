import { z } from "zod";
import { PlannerConfigSchema, PlannerQuerySchema } from "./planner.schema";

export const CALENDAR_SUBSCRIPTION_LIMIT = 10;
export const ManageCalendarSubscriptionsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z
    .object({
      action: z.literal("create"),
      config: PlannerConfigSchema,
      includePersonalEvents: z.boolean().default(false),
    })
    .strict(),
  z.object({ action: z.literal("revoke"), id: z.uuid() }).strict(),
]);
export type ManageCalendarSubscriptionsInput = z.infer<typeof ManageCalendarSubscriptionsSchema>;
export type SubscriptionList = {
  subscriptions: Array<{ id: string; createdAt: string }>;
  created?: { id: string; url: string };
};

export const ExportPlannerSchema = PlannerQuerySchema.extend({
  includePersonalEvents: z.boolean().default(false),
});

export const ReadCalendarSubscriptionSchema = z.object({ token: z.string().regex(/^[\w-]{43}$/u) }).strict();
export type ReadCalendarSubscription = z.infer<typeof ReadCalendarSubscriptionSchema>;
