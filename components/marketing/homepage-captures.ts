import type { AssetLocale } from "@/i18n/locale-registry";

import captures from "./homepage-captures.json";

type CaptureSize = { height: number; width: number };

export type HomepageCaptureName = keyof typeof captures;
export type HomepageCaptureTheme = "dark" | "light";

export const HOMEPAGE_CAPTURES: Record<HomepageCaptureName, Record<AssetLocale, CaptureSize>> = captures;

export function homepageCaptureSrc(name: HomepageCaptureName, locale: AssetLocale, theme: HomepageCaptureTheme) {
  return `/captures/${theme}/${name}-${locale}.png`;
}
