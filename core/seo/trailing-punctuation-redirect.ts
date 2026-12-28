import type { PermanentRedirect } from "@/core/seo/permanent-redirects";

export const TRAILING_PUNCTUATION_REDIRECT: PermanentRedirect = {
  source: "/:path((?!api/|_next/)[a-z0-9][a-z0-9/_-]*):punctuation([;,.\\)\\]]+)",
  destination: "/:path",
  permanent: true,
};
