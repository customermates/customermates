import type { PermanentRedirect } from "@/core/seo/permanent-redirects";

export const BROKEN_LINK_REDIRECTS: readonly PermanentRedirect[] = [
  { source: "/openapi.json", destination: "/v1/openapi.json", permanent: true },
  {
    source: "/:path((?!api/|_next/)[a-z0-9][a-z0-9/_-]*):punctuation([;,.\\)\\]]+)",
    destination: "/:path",
    permanent: true,
  },
];
