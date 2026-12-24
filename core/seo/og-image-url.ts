import { BRAND_NAME } from "@/core/config/brand";

export const OG_IMAGE_PATH = "/og/image.png";
export const OG_TITLE_MAX_LENGTH = 120;
export const OG_DESCRIPTION_MAX_LENGTH = 240;

export type OgImageText = { title: string; description?: string };

export function normalizeOgText(value: string | null | undefined, maxLength: number): string | undefined {
  const text = (value ?? "")
    .normalize("NFC")
    .replace(/\u202f/gu, "\u00a0")
    .replace(/\p{Cf}/gu, "")
    .replace(/\p{Cc}/gu, " ")
    .replace(/[^\S\u00a0]+/gu, " ")
    .trim();
  if (!text) return undefined;
  const characters = Array.from(text);
  if (characters.length <= maxLength) return text;
  return `${characters
    .slice(0, maxLength - 1)
    .join("")
    .trimEnd()}…`;
}

export function ogImageText(title: string | null | undefined, description?: string | null): OgImageText {
  const normalizedDescription = normalizeOgText(description, OG_DESCRIPTION_MAX_LENGTH);
  return {
    title: normalizeOgText(title, OG_TITLE_MAX_LENGTH) ?? BRAND_NAME,
    ...(normalizedDescription ? { description: normalizedDescription } : {}),
  };
}

export function ogImagePath(title: string, description?: string): string {
  const text = ogImageText(title, description);
  const params = new URLSearchParams({ title: text.title });

  if (text.description) params.set("description", text.description);

  return `${OG_IMAGE_PATH}?${params.toString()}`;
}
