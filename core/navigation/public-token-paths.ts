import { ROUTING_LOCALES } from "../../i18n/locale-registry";
import { escapeRegExp } from "../utils/escape-reg-exp";

/** Public pages whose last path segment is a link token people paste into messages, mails and posts. */
export const PUBLIC_TOKEN_ROUTES = [
  "/invitation/:token",
  "/p/:token",
  "/book/:token",
  "/book/manage/:token",
  "/f/:token",
] as const;

// Every token these routes accept is base64url (booking and manage tokens), nanoid (invitations) or hex
// (signed form and shared-page links), so its characters are all from this alphabet.
const TOKEN_ALPHABET = "A-Za-z0-9_-";

// Sentence punctuation, dashes, closing quotes and brackets, Markdown marks and the invisible spaces that a messenger
// or mail client takes into a link pasted at the end of a sentence. None of them is in the token alphabet.
const TRAILING_PUNCTUATION = ".,;:!?)\\]}>'\"*`~…–—”’»›）」』】〉》。，、！？；：\\u00a0\\u200b";

const PREFIXES = PUBLIC_TOKEN_ROUTES.map((route) => escapeRegExp(route.replace("/:token", "")))
  .sort((a, b) => b.length - a.length)
  .join("|");

const LOCALES = ROUTING_LOCALES.map(escapeRegExp).join("|");

const PUNCTUATED_TOKEN_PATH = new RegExp(
  `^((?:/(?:${LOCALES}))?(?:${PREFIXES})/)([${TOKEN_ALPHABET}]+)[${TRAILING_PUNCTUATION}]+/?$`,
  "u",
);

/**
 * The clean path of a public token link that arrived with sentence punctuation stuck to its token, such as
 * `/en/book/abc.` from "…book here: https://…/en/book/abc." The pathname is the percent-encoded one of the
 * request; `null` when the path is no such link.
 */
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
