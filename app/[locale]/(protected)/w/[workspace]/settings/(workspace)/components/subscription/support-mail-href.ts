import { SUPPORT_EMAIL } from "@/core/config/brand";
import { contactHref } from "@/core/utils/contact-href";

export function supportMailHref(subject: string): string | null {
  const href = contactHref("email", SUPPORT_EMAIL);
  return href ? `${href}?subject=${encodeURIComponent(subject)}` : null;
}
