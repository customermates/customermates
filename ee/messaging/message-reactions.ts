import type { MessageReactionEntry } from "./messaging.schema";

function sameReactor(a: MessageReactionEntry, b: MessageReactionEntry): boolean {
  if (a.isSelf || b.isSelf) return a.isSelf && b.isSelf;
  return a.attendeeId === b.attendeeId;
}

export function mergeMessageReaction(
  stored: readonly MessageReactionEntry[],
  reaction: MessageReactionEntry,
): MessageReactionEntry[] {
  const others = stored.filter((entry) => !sameReactor(entry, reaction));
  return reaction.value === "" ? others : [...others, reaction];
}
