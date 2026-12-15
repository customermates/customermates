import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { createZodError } from "@/core/validation/validation.utils";

const interactors = vi.hoisted(() => ({
  attach: vi.fn(),
  createUpload: vi.fn(),
  getFile: vi.fn(),
  rename: vi.fn(),
  readContent: vi.fn(),
  readByGrant: vi.fn(),
  uploadContent: vi.fn(),
  uploadByGrant: vi.fn(),
}));

vi.mock("@/core/di", () => ({
  getAttachRecordFileInteractor: () => ({ invoke: interactors.attach }),
  getCreateRecordFileUploadInteractor: () => ({ invoke: interactors.createUpload }),
  getGetRecordFileInteractor: () => ({ invoke: interactors.getFile }),
  getRenameRecordFileInteractor: () => ({ invoke: interactors.rename }),
  getDownloadRecordFileInteractor: () => ({ invoke: interactors.readContent }),
  getDownloadRecordFileByGrantInteractor: () => ({ invoke: interactors.readByGrant }),
  getUploadRecordFileContentInteractor: () => ({ invoke: interactors.uploadContent }),
  getUploadRecordFileContentByGrantInteractor: () => ({ invoke: interactors.uploadByGrant }),
}));

import { POST as createUpload } from "../uploads/route";
import { GET as getFile, PATCH as renameFile } from "../[id]/route";
import { GET as download, PUT as upload } from "../[id]/content/route";
import { POST as attach } from "../[id]/attach/route";

const FILE_ID = "40000000-0000-4000-8000-000000000001";
const params = { params: Promise.resolve({ id: FILE_ID }) };

function failure(code: CustomErrorCode, kind?: string) {
  return { ok: false, error: createZodError(code, [], { error: code, ...(kind ? { kind } : {}) }) };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("file routes", () => {
  it("starts an upload and maps a full workspace storage to 409", async () => {
    interactors.createUpload.mockResolvedValueOnce({ ok: true, data: { fileId: FILE_ID, upload: { url: "u" } } });
    const body = { typeId: FILE_ID, fieldId: FILE_ID, name: "a.pdf", size: 1, mimeType: "application/pdf" };
    const request = () =>
      new NextRequest("http://localhost:4105/api/v1/files/uploads", { method: "POST", body: JSON.stringify(body) });
    const started = await createUpload(request());
    expect(started.status).toBe(200);
    expect(await started.json()).toEqual({ fileId: FILE_ID, upload: { url: "u" } });
    expect(interactors.createUpload).toHaveBeenCalledWith(body);

    interactors.createUpload.mockResolvedValueOnce(failure(CustomErrorCode.storageQuotaExceeded, "conflict"));
    const full = await createUpload(request());
    expect(full.status).toBe(409);
    expect((await full.json()).error.issues[0].customCode).toBe("storageQuotaExceeded");
  });

  it("attaches the file of the path to the record of the body and maps a file in another record to 400", async () => {
    const body = { typeId: FILE_ID, recordId: FILE_ID, fieldId: FILE_ID, mode: "append", fileId: "ignored" };
    const request = () =>
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}/attach`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    interactors.attach.mockResolvedValueOnce({ ok: true, data: { file: { id: FILE_ID }, attached: true } });
    const attached = await attach(request(), params);
    expect(attached.status).toBe(200);
    expect(await attached.json()).toEqual({ file: { id: FILE_ID }, attached: true });
    expect(interactors.attach).toHaveBeenCalledWith({ ...body, fileId: FILE_ID });

    interactors.attach.mockResolvedValueOnce(failure(CustomErrorCode.recordFileUnavailable, "validation"));
    const refused = await attach(request(), params);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.issues[0].customCode).toBe("recordFileUnavailable");
  });

  it("renames the file of the path and maps an invalid name to 400 and a refused edit to 403", async () => {
    const request = (body: unknown) =>
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}`, { method: "PATCH", body: JSON.stringify(body) });
    interactors.rename.mockResolvedValueOnce({ ok: true, data: { id: FILE_ID, name: "Offer.pdf" } });
    const renamed = await renameFile(request({ name: "Offer", fileId: "ignored" }), params);
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ id: FILE_ID, name: "Offer.pdf" });
    expect(interactors.rename).toHaveBeenCalledWith({ name: "Offer", fileId: FILE_ID });

    interactors.rename.mockResolvedValueOnce(failure(CustomErrorCode.recordFileNameInvalid, "validation"));
    const invalid = await renameFile(request({ name: "a/b" }), params);
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.issues[0].customCode).toBe("recordFileNameInvalid");

    interactors.rename.mockResolvedValueOnce(failure(CustomErrorCode.permissionDenied, "authorization"));
    expect((await renameFile(request({ name: "Offer" }), params)).status).toBe(403);
  });

  it("returns file details and 404 for unknown files", async () => {
    interactors.getFile.mockResolvedValueOnce({ ok: true, data: { id: FILE_ID } });
    expect(
      await (await getFile(new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}`), params)).json(),
    ).toEqual({
      id: FILE_ID,
    });
    expect(interactors.getFile).toHaveBeenCalledWith({ fileId: FILE_ID });
    interactors.getFile.mockResolvedValueOnce(failure(CustomErrorCode.recordFileNotFound));
    expect((await getFile(new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}`), params)).status).toBe(404);
  });

  it("streams the content with the interactor's status and headers and forwards range and download", async () => {
    interactors.readContent.mockResolvedValueOnce({
      ok: true,
      data: {
        status: 206,
        headers: { "content-type": "image/png", "content-range": "bytes 0-1/4", "x-content-type-options": "nosniff" },
        body: new Response("ab").body,
      },
    });
    const response = await download(
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}/content?download=1`, {
        headers: { range: "bytes=0-1" },
      }),
      params,
    );
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-1/4");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toBe("ab");
    expect(interactors.readContent).toHaveBeenCalledWith({
      fileId: FILE_ID,
      range: "bytes=0-1",
      download: true,
      redirectVideoToStorage: true,
    });
    expect(interactors.readByGrant).not.toHaveBeenCalled();
  });

  it("passes a browser's redirect to the storage link on and never redirects an API key or bearer request", async () => {
    const presigned = "https://store.private.blob.vercel-storage.com/company/video?vercel-blob-signature=s";
    interactors.readContent.mockResolvedValue({
      ok: true,
      data: { status: 307, headers: { location: presigned, "cache-control": "private, no-store" }, body: null },
    });
    const url = `http://localhost:4105/api/v1/files/${FILE_ID}/content`;
    const response = await download(new NextRequest(url, { headers: { range: "bytes=0-1" } }), params);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(presigned);
    expect(response.headers.get("cache-control")).toBe("private, no-store");

    const integrations: Array<Record<string, string>> = [
      { "x-api-key": "key" },
      { authorization: "Bearer token" },
      { authorization: "bearer token" },
    ];
    for (const headers of integrations) {
      interactors.readContent.mockClear();
      await download(new NextRequest(url, { headers: { ...headers, range: "bytes=0-1" } }), params);
      expect(interactors.readContent).toHaveBeenCalledWith(expect.objectContaining({ redirectVideoToStorage: false }));
    }
  });

  it("uses the signed link instead of the session when a token is present", async () => {
    interactors.readByGrant.mockResolvedValueOnce({
      ok: true,
      data: { status: 416, headers: { "content-range": "bytes */4" }, body: null },
    });
    const response = await download(
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}/content?token=signed`),
      params,
    );
    expect(response.status).toBe(416);
    expect(interactors.readByGrant).toHaveBeenCalledWith({
      fileId: FILE_ID,
      range: null,
      download: false,
      token: "signed",
    });
    interactors.readByGrant.mockResolvedValueOnce(failure(CustomErrorCode.recordFileLinkInvalid));
    const expired = await download(
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}/content?token=old`),
      params,
    );
    expect(expired.status).toBe(401);
  });

  it("never falls back to a session when the first of duplicate file tokens is empty", async () => {
    interactors.readByGrant.mockResolvedValueOnce(failure(CustomErrorCode.recordFileLinkInvalid));
    interactors.uploadByGrant.mockResolvedValueOnce(failure(CustomErrorCode.recordFileLinkInvalid));
    const url = `http://localhost:4105/api/v1/files/${FILE_ID}/content?token=&token=invalid`;
    await download(new NextRequest(url), params);
    await upload(new NextRequest(url, { method: "PUT", body: "x" }), params);
    expect(interactors.readByGrant).toHaveBeenCalledWith(expect.objectContaining({ fileId: FILE_ID, token: "" }));
    expect(interactors.uploadByGrant).toHaveBeenCalledWith(expect.objectContaining({ fileId: FILE_ID, token: "" }));
    expect(interactors.readContent).not.toHaveBeenCalled();
    expect(interactors.uploadContent).not.toHaveBeenCalled();
  });

  it("hands the raw request body to the upload and answers with the stored size", async () => {
    interactors.uploadByGrant.mockImplementationOnce(async ({ body }: { body: ReadableStream<Uint8Array> }) => ({
      ok: true,
      data: { fileId: FILE_ID, size: (await new Response(body).arrayBuffer()).byteLength, sha256: "hash" },
    }));
    const response = await upload(
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}/content?token=signed`, {
        method: "PUT",
        body: new Uint8Array([1, 2, 3]),
      }),
      params,
    );
    expect(await response.json()).toEqual({ fileId: FILE_ID, size: 3, sha256: "hash" });
    expect(interactors.uploadByGrant).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: FILE_ID, token: "signed" }),
    );

    interactors.uploadContent.mockResolvedValueOnce(failure(CustomErrorCode.recordFileUploadIncomplete));
    const refused = await upload(
      new NextRequest(`http://localhost:4105/api/v1/files/${FILE_ID}/content`, { method: "PUT", body: "x" }),
      params,
    );
    expect(refused.status).toBe(400);
    expect(interactors.uploadContent).toHaveBeenCalledWith(expect.objectContaining({ fileId: FILE_ID }));
  });
});
