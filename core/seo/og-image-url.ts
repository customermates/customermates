export function ogImagePath(title: string, description?: string): string {
  const params = new URLSearchParams({ title });

  if (description) params.set("description", description);

  return `/og/image.png?${params.toString()}`;
}
