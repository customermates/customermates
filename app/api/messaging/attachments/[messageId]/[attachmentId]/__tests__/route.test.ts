import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const provider = vi.hoisted(() => ({ download: vi.fn() }));
const attachment = vi.hoisted(() => ({ fileName: "offer.pdf" }));

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));
vi.mock("@/core/di", async () => {
  const { GetMessageAttachmentInteractor } = await import("@/ee/messaging/inbox/get-message-attachment.interactor");
  const interactor = new GetMessageAttachmentInteractor(
    {
      findAttachmentForMessageOrThrow: () =>
        Promise.resolve({
          unipileAccountId: "account",
          provider: "GMAIL",
          unipileThreadId: "thread",
          unipileMessageId: "message",
          fileName: attachment.fileName,
          mime: "application/pdf",
          size: 10,
        }),
    } as never,
    { downloadAttachment: provider.download } as never,
    { require: () => Promise.resolve(null) } as never,
    {} as never,
    {} as never,
  );
  return { getGetMessageAttachmentInteractor: () => interactor };
});

import { runWithTenant } from "@/core/decorators/tenant-context";
import { StructuredErrorResponseSchema } from "@/core/api/structured-interactor-handler";
import { UnipileRequestError } from "@/ee/messaging/unipile-request-error";

import { GET } from "../route";

const MESSAGE_ID = "00000000-0000-4000-8000-000000000001";
const request = () => new NextRequest(`http://localhost/api/messaging/attachments/${MESSAGE_ID}/a`);
const params = { params: Promise.resolve({ messageId: MESSAGE_ID, attachmentId: "a" }) };
const get = () => runWithTenant(createMockUser(), () => GET(request(), params));

describe("attachment download provider failures", () => {
  it.each([
    ["a disconnected channel", new UnipileRequestError(401, "provider/invalid_credentials", ""), 409, "conflict"],
    ["a restricted channel", new UnipileRequestError(403, "api/account_restricted", ""), 409, "conflict"],
    ["a timeout", new UnipileRequestError(0, null, ""), 422, "unavailable"],
    ["a provider refusal", new UnipileRequestError(422, "provider/unprocessable_entity", ""), 422, "unavailable"],
    ["a provider outage", new UnipileRequestError(503, null, ""), 422, "unavailable"],
    ["a missing attachment", new UnipileRequestError(404, "errors/resource_not_found", ""), 404, "not_found"],
    ["a rate limit", new UnipileRequestError(429, null, ""), 429, "rate_limit"],
  ])("answers %s with status %s and a structured failure body", async (_label, error, status, kind) => {
    provider.download.mockRejectedValueOnce(error);

    const response = await get();

    expect(response.status).toBe(status);
    expect(StructuredErrorResponseSchema.parse(await response.json()).error.kind).toBe(kind);
    if (status === 429) expect(response.headers.get("retry-after")).toBe("30");
  });

  it("streams the attachment with its stored file name", async () => {
    provider.download.mockResolvedValueOnce({ body: new Blob(["pdf"]).stream(), contentType: null });

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      `inline; filename="offer.pdf"; filename*=UTF-8''offer.pdf`,
    );
  });

  it.each([
    ["an SVG image", "evil.svg", "image/svg+xml"],
    ["an HTML page", "evil.html", "text/html; charset=utf-8"],
    ["an XHTML page", "evil.xhtml", "application/xhtml+xml"],
    ["a file with an unreadable type", "evil", "not a type"],
  ])("downloads %s instead of showing it, so its scripts never run on the app origin", async (_label, name, type) => {
    attachment.fileName = name;
    provider.download.mockResolvedValueOnce({ body: new Blob(["<svg onload=alert(1)>"]).stream(), contentType: type });

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; /u);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).not.toContain("sandbox");
    expect(response.headers.get("content-type")).not.toContain(";");
  });

  it("shows a raster image inline in a sandbox, and a PDF inline for the browser viewer", async () => {
    attachment.fileName = "photo.png";
    provider.download.mockResolvedValueOnce({ body: new Blob(["png"]).stream(), contentType: "image/png" });
    const image = await get();
    expect(image.headers.get("content-disposition")).toMatch(/^inline; /u);
    expect(image.headers.get("content-security-policy")).toMatch(/^sandbox; frame-ancestors /u);

    attachment.fileName = "offer.pdf";
    provider.download.mockResolvedValueOnce({ body: new Blob(["pdf"]).stream(), contentType: "application/pdf" });
    const pdf = await get();
    expect(pdf.headers.get("content-disposition")).toMatch(/^inline; /u);
    expect(pdf.headers.get("content-security-policy")).toMatch(/^frame-ancestors /u);
  });

  it("downloads an attachment that has no file name under a neutral one", async () => {
    attachment.fileName = null as unknown as string;
    provider.download.mockResolvedValueOnce({ body: new Blob(["x"]).stream(), contentType: "text/html" });

    const response = await get();

    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="attachment"; filename*=UTF-8''attachment`,
    );
    attachment.fileName = "offer.pdf";
  });

  it("streams an attachment whose name has a decomposed umlaut, which a plain header cannot carry", async () => {
    attachment.fileName = "De-Minimis-Erklärung-mit-Testat.pdf";
    provider.download.mockResolvedValueOnce({ body: new Blob(["pdf"]).stream(), contentType: null });

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      `inline; filename="De-Minimis-Erkla_rung-mit-Testat.pdf"; filename*=UTF-8''De-Minimis-Erkla%CC%88rung-mit-Testat.pdf`,
    );
  });
});
