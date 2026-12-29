export function shortTitle(title: string): string {
  return title.split(/\s*:\s/u)[0];
}
