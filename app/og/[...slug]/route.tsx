import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { generateOgImage } from "../generate-og-image";
import { isPageImagePath } from "../page-image-paths";

import { requestAddress } from "@/core/network/request-address";
import { TokenBucketRateLimiter } from "@/core/network/token-bucket-rate-limiter";
import { OG_IMAGE_PATH, ogImagePath, ogImageText } from "@/core/seo/og-image-url";
import { MINUTE_MS } from "@/core/utils/date";

const OG_IMAGE_CACHE_CONTROL = "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800";
const ORDINARY_IMAGE_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400";
const OG_RENDERS_PER_VISITOR_PER_MINUTE = 60;

const renderLimiter = new TokenBucketRateLimiter(OG_RENDERS_PER_VISITOR_PER_MINUTE, MINUTE_MS);

const logoDataUrlPromise = readFile(join(process.cwd(), "public/images/light/customermates-square.svg"), "utf8").then(
  (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
);

const interRegularPromise = readFile(
  join(process.cwd(), "node_modules/@fontsource/inter/files/inter-latin-400-normal.woff"),
);
const interBoldPromise = readFile(
  join(process.cwd(), "node_modules/@fontsource/inter/files/inter-latin-700-normal.woff"),
);

function isCanonical(url: URL, text: { title: string; description?: string }): boolean {
  const keys = [...url.searchParams.keys()];
  const expectedKeys = text.description ? ["title", "description"] : ["title"];
  return (
    url.pathname === OG_IMAGE_PATH &&
    keys.length === expectedKeys.length &&
    expectedKeys.every((key) => url.searchParams.getAll(key).length === 1) &&
    url.searchParams.get("title") === text.title &&
    (url.searchParams.get("description") ?? undefined) === text.description
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const text = ogImageText(url.searchParams.get("title"), url.searchParams.get("description"));
  if (!isCanonical(url, text)) {
    return new Response(null, {
      status: 308,
      headers: { Location: ogImagePath(text.title, text.description), "Cache-Control": OG_IMAGE_CACHE_CONTROL },
    });
  }

  if (!(await isPageImagePath(ogImagePath(text.title, text.description)))) {
    return new Response(null, {
      status: 307,
      headers: { Location: ogImagePath(""), "Cache-Control": ORDINARY_IMAGE_CACHE_CONTROL },
    });
  }

  const address = requestAddress(req);
  const admission = address ? renderLimiter.admit(address) : { allowed: true as const };
  if (!admission.allowed) {
    return new Response(null, {
      status: 429,
      headers: { "Retry-After": String(admission.retryAfterSeconds), "Cache-Control": "no-store" },
    });
  }

  const title = text.title.startsWith("Customermates") ? text.title : `Customermates - ${text.title}`;
  const [interRegular, interBold, logoDataUrl] = await Promise.all([
    interRegularPromise,
    interBoldPromise,
    logoDataUrlPromise,
  ]);

  return new ImageResponse(
    generateOgImage({
      description: text.description,
      logoDataUrl,
      title,
    }),
    {
      fonts: [
        {
          data: interRegular,
          name: "Inter",
          style: "normal",
          weight: 400,
        },
        {
          data: interBold,
          name: "Inter",
          style: "normal",
          weight: 700,
        },
      ],
      headers: { "Cache-Control": OG_IMAGE_CACHE_CONTROL },
      height: 630,
      width: 1200,
    },
  );
}
