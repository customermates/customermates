export function withSourceTimeZone<T extends { source: { timeZone?: string } }>(
  query: T,
  timeZone: string | undefined,
): T {
  return timeZone ? { ...query, source: { ...query.source, timeZone } } : query;
}
