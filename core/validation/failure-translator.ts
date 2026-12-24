import { getTranslations } from "next-intl/server";

export function failureTranslator() {
  return getTranslations("Common.errors");
}
