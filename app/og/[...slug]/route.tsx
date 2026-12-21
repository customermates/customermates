import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { generateOgImage } from "../generate-og-image";

const logoDataUrlPromise = readFile(join(process.cwd(), "public/images/light/customermates-square.svg"), "utf8").then(
  (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
);

const interRegularPromise = readFile(
  join(process.cwd(), "node_modules/@fontsource/inter/files/inter-latin-400-normal.woff"),
);
const interBoldPromise = readFile(
  join(process.cwd(), "node_modules/@fontsource/inter/files/inter-latin-700-normal.woff"),
);

// Each render runs in a function on the same Vercel team as every other site, so identical URLs are served from the
// CDN and the text is capped: a long or endlessly varied query string cannot buy unbounded rendering time.
const OG_TITLE_MAX_CHARS = 120;
const OG_DESCRIPTION_MAX_CHARS = 240;
const OG_CACHE_CONTROL = "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawTitle = searchParams.get("title")?.trim().slice(0, OG_TITLE_MAX_CHARS) || "Customermates";
  const title = rawTitle.startsWith("Customermates") ? rawTitle : `Customermates - ${rawTitle}`;
  const description = searchParams.get("description")?.trim().slice(0, OG_DESCRIPTION_MAX_CHARS) || undefined;
  const [interRegular, interBold, logoDataUrl] = await Promise.all([
    interRegularPromise,
    interBoldPromise,
    logoDataUrlPromise,
  ]);

  return new ImageResponse(
    generateOgImage({
      description,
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
      headers: { "Cache-Control": OG_CACHE_CONTROL },
      height: 630,
      width: 1200,
    },
  );
}
