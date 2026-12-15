import type { FileStorageDriver } from "@/core/storage/file-storage-driver";

import { describe, expect, it, vi } from "vitest";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { createMockUser } from "@/tests/helpers/mock-user";
import {
  createMockDiModule,
  MOCK_ENV_MODULE,
  MOCK_PRISMA_DB_MODULE,
  MOCK_ZOD_MODULE,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { CustomErrorCode } from "@/core/validation/validation.types";
import { fail } from "@/core/validation/interactor-failure-server";
import { DownloadRecordFileInteractor } from "../download-record-file.interactor";
import { RECORD_FILE_LINK_SECONDS } from "../record-file-grant";

const FILE_ID = "20000000-0000-4000-8000-000000000001";
const PRESIGNED = "https://store.private.blob.vercel-storage.com/company/video?vercel-blob-signature=s";

function file(mimeType: string) {
  return { id: FILE_ID, name: "Demo", mimeType, size: 64, storageDriver: "vercel-blob", storageKey: "company/video" };
}

function setup(mimeType = "video/mp4", withLinks = true) {
  const downloadLink = vi.fn<NonNullable<FileStorageDriver["downloadLink"]>>().mockResolvedValue(PRESIGNED);
  const read = vi.fn<FileStorageDriver["read"]>().mockResolvedValue({
    stream: new Response(new Uint8Array(2)).body as ReadableStream<Uint8Array>,
    size: 64,
    contentType: mimeType,
  });
  const driver = { name: "vercel-blob", read, ...(withLinks ? { downloadLink } : {}) } as unknown as FileStorageDriver;
  const access = { readableFile: vi.fn().mockResolvedValue({ ok: true, data: file(mimeType) }) };
  const interactor = new DownloadRecordFileInteractor(access as never, () => driver, "frame-ancestors 'self'");
  const invoke = (input: Parameters<DownloadRecordFileInteractor["invoke"]>[0]) =>
    runWithTenant(mockUser, () => interactor.invoke(input));
  return { access, downloadLink, read, invoke };
}

describe("downloading a record file's content", () => {
  it("sends a browser's range request for an inline video to a short-lived storage link without reading the bytes", async () => {
    const { downloadLink, read, invoke } = setup();

    const result = await invoke({ fileId: FILE_ID, range: "bytes=0-1", redirectVideoToStorage: true });

    expect(result).toEqual({
      ok: true,
      data: { status: 307, headers: { location: PRESIGNED, "cache-control": "private, no-store" }, body: null },
    });
    expect(downloadLink).toHaveBeenCalledWith({
      key: "company/video",
      mimeType: "video/mp4",
      expiresInSeconds: RECORD_FILE_LINK_SECONDS,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["the caller does not ask for it", "video/mp4", { range: "bytes=0-1" }, true],
    ["there is no range", "video/mp4", { redirectVideoToStorage: true }, true],
    [
      "the video is downloaded",
      "video/mp4",
      { range: "bytes=0-1", download: true, redirectVideoToStorage: true },
      true,
    ],
    ["the file is no video", "application/pdf", { range: "bytes=0-1", redirectVideoToStorage: true }, true],
    ["the storage has no links (database)", "video/mp4", { range: "bytes=0-1", redirectVideoToStorage: true }, false],
  ] as const)("serves the bytes itself when %s", async (_label, mimeType, input, withLinks) => {
    const { downloadLink, read, invoke } = setup(mimeType, withLinks);

    const result = await invoke({ fileId: FILE_ID, ...input });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).not.toBe(307);
    expect(downloadLink).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledOnce();
  });

  it("serves the bytes itself when the storage offers no link for the file, such as a type mismatch", async () => {
    const { downloadLink, read, invoke } = setup();
    downloadLink.mockResolvedValue(null);

    const result = await invoke({ fileId: FILE_ID, range: "bytes=0-1", redirectVideoToStorage: true });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).toBe(206);
    expect(downloadLink).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledOnce();
  });

  it("checks access before it hands out a storage link", async () => {
    const { access, downloadLink, invoke } = setup();
    access.readableFile.mockResolvedValue(fail(CustomErrorCode.recordFileNotFound, ["fileId"]));

    const result = await invoke({ fileId: FILE_ID, range: "bytes=0-1", redirectVideoToStorage: true });

    expect(result.ok).toBe(false);
    expect(downloadLink).not.toHaveBeenCalled();
  });
});
