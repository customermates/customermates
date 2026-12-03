import type { NextRequest } from "next/server";

import { NextResponse } from "next/server";

import { handleError, interactorFailureResponse } from "@/core/api/structured-interactor-handler";
import { frameAncestorsPolicy } from "@/core/config/environment";
import { getGetMessageAttachmentInteractor } from "@/core/di";
import { env } from "@/env";
import { normalizeRecordFileMimeType } from "@/features/record-files/record-file-name";
import { recordFileContentDisposition, recordFileServedInline } from "@/features/record-files/record-file-response";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ messageId: string; attachmentId: string }> },
) {
  const { messageId, attachmentId } = await params;
  try {
    const result = await getGetMessageAttachmentInteractor().invoke({ messageId, attachmentId });
    if (!result.ok) return interactorFailureResponse(result.error);
    const { data } = result;

    const mimeType = normalizeRecordFileMimeType(data.contentType);
    const inline = recordFileServedInline(mimeType, false);
    const frameAncestors = frameAncestorsPolicy(env.APP_MODE);
    const headers: Record<string, string> = {
      "content-type": mimeType,
      "content-disposition": recordFileContentDisposition(data.fileName ?? "attachment", inline),
      "x-content-type-options": "nosniff",
      "content-security-policy":
        inline && mimeType !== "application/pdf" ? `sandbox; ${frameAncestors}` : frameAncestors,
      "cache-control": "private, max-age=300",
    };

    return new NextResponse(data.body, { status: 200, headers });
  } catch (error) {
    return handleError(error);
  }
}
