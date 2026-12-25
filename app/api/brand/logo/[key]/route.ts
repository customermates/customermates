import { storedImageResponse } from "@/core/api/stored-image-response";
import { handleError } from "@/core/api/structured-interactor-handler";
import { getReadWorkspaceBrandLogoInteractor } from "@/core/di";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params;
    return storedImageResponse(await getReadWorkspaceBrandLogoInteractor().invoke({ key }));
  } catch (error) {
    return handleError(error);
  }
}
