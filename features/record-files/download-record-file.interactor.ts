import type { Validated } from "@/core/validation/validation.utils";
import type { FileStorageDrivers } from "@/core/storage/file-storage-driver";
import type { DownloadRecordFile } from "./record-file.schema";
import type { RecordFileAccessService } from "./record-file-access.service";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DownloadRecordFileSchema } from "./record-file.schema";
import { RECORD_FILE_LINK_SECONDS } from "./record-file-grant";
import { parseRecordFileRange, recordFileResponseHeaders, recordFileServedInline } from "./record-file-response";

export type RecordFileDownload = {
  status: 200 | 206 | 307 | 416;
  headers: Record<string, string>;
  body: ReadableStream<Uint8Array> | null;
};

@AllowInDemoMode
@TenantInteractor()
export class DownloadRecordFileInteractor extends AuthenticatedInteractor<DownloadRecordFile, RecordFileDownload> {
  constructor(
    private access: Pick<RecordFileAccessService, "readableFile">,
    private drivers: FileStorageDrivers,
    private frameAncestors: string,
  ) {
    super();
  }

  @Validate(DownloadRecordFileSchema)
  async invoke({ fileId, range, download, redirectVideoToStorage }: DownloadRecordFile): Validated<RecordFileDownload> {
    const readable = await this.access.readableFile(fileId);
    if (!readable.ok) return readable;
    const file = readable.data;
    const driver = this.drivers(file.storageDriver);
    const inline = recordFileServedInline(file.mimeType, download === true);
    const location =
      redirectVideoToStorage && range && inline && file.mimeType.startsWith("video/")
        ? await driver.downloadLink?.({
            key: file.storageKey,
            mimeType: file.mimeType,
            expiresInSeconds: RECORD_FILE_LINK_SECONDS,
          })
        : null;
    if (location) {
      return {
        ok: true,
        data: { status: 307, headers: { location, "cache-control": "private, no-store" }, body: null },
      };
    }
    const requested = parseRecordFileRange(range ?? null, file.size);
    if (requested === "unsatisfiable") {
      return {
        ok: true,
        data: {
          status: 416,
          headers: { "content-range": `bytes */${file.size}`, "cache-control": "private, no-store" },
          body: null,
        },
      };
    }
    const stored = await driver.read(file.storageKey, requested ?? undefined);
    if (!stored) return failNotFound(CustomErrorCode.recordFileNotFound, ["fileId"]);
    return {
      ok: true,
      data: {
        status: requested ? 206 : 200,
        headers: recordFileResponseHeaders({
          name: file.name,
          mimeType: file.mimeType,
          size: file.size,
          inline,
          range: requested,
          frameAncestors: this.frameAncestors,
        }),
        body: stored.stream,
      },
    };
  }
}
