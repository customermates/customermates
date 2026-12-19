import { handleError } from "@/core/api/structured-interactor-handler";
import { getReadBookingImageInteractor } from "@/core/di";

export const dynamic = "force-dynamic";

const NOT_FOUND_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params;
    const image = await getReadBookingImageInteractor().invoke({ key });
    if (!image) return new Response(null, { status: 404, headers: NOT_FOUND_HEADERS });

    return new Response(image.bytes, {
      headers: {
        "Content-Type": image.type,
        "Content-Length": String(image.bytes.byteLength),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
