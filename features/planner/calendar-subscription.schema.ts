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
export const SubscriptionListSchema = z
  .object({
    subscriptions: z.array(z.object({ id: z.string(), createdAt: z.string() }).strict()),
    created: z.object({ id: z.string(), url: z.string() }).strict().optional(),
  })
  .strict();
export type SubscriptionList = z.infer<typeof SubscriptionListSchema>;

export function calendarSubscriptionList(rows: ReadonlyArray<{ id: string; createdAt: Date }>): SubscriptionList {
  return { subscriptions: rows.map(({ id, createdAt }) => ({ id, createdAt: createdAt.toISOString() })) };
}

export const ExportPlannerSchema = PlannerQuerySchema.extend({
  includePersonalEvents: z.boolean().default(false),
});

export const ReadCalendarSubscriptionSchema = z.object({ token: z.string().regex(/^[\w-]{43}$/u) }).strict();
export type ReadCalendarSubscription = z.infer<typeof ReadCalendarSubscriptionSchema>;
