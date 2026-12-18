export const CHANGE_ACTIVITY_KINDS = ["record", "audit", "configuration"] as const;
export const MESSAGING_ACTIVITY_KINDS = ["message", "activity", "calendar_event"] as const;
export const ACTIVITY_KINDS = [...CHANGE_ACTIVITY_KINDS, ...MESSAGING_ACTIVITY_KINDS] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type MessagingActivityKind = (typeof MESSAGING_ACTIVITY_KINDS)[number];

export function isChangeActivityKind(kind: ActivityKind): kind is (typeof CHANGE_ACTIVITY_KINDS)[number] {
  return CHANGE_ACTIVITY_KINDS.some((change) => change === kind);
}
