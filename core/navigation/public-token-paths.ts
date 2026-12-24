import { ROUTING_LOCALES } from "../../i18n/locale-registry";
import { escapeRegExp } from "../utils/escape-reg-exp";

export const PUBLIC_TOKEN_ROUTES = [
  "/invitation/:token",
  "/p/:token",
  "/book/:token",
  "/book/manage/:token",
  "/f/:token",
] as const;

const BASE64URL_NANOID_AND_HEX_TOKEN_ALPHABET = "A-Za-z0-9_-";

const SENTENCE_PUNCTUATION_PASTED_INTO_LINKS = ".,;:!?)\\]}>'\"*`~…–—“”‘’«»‹›）」』】〉》。，、！？；：\\u00a0\\u200b";

const PREFIXES = PUBLIC_TOKEN_ROUTES.map((route) => escapeRegExp(route.replace("/:token", "")))
  .sort((a, b) => b.length - a.length)
  .join("|");

const LOCALES = ROUTING_LOCALES.map(escapeRegExp).join("|");

const PUNCTUATED_TOKEN_PATH = new RegExp(
  `^((?:/(?:${LOCALES}))?(?:${PREFIXES})/)([${BASE64URL_NANOID_AND_HEX_TOKEN_ALPHABET}]+)[${SENTENCE_PUNCTUATION_PASTED_INTO_LINKS}]+/?$`,
  "u",
);

export function publicTokenPathWithoutTrailingPunctuation(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const match = PUNCTUATED_TOKEN_PATH.exec(decoded);
  return match ? `${match[1]}${match[2]}` : null;
}
