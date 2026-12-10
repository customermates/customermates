import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  read: vi.fn(),
  deletePermanently: vi.fn(),
  empty: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
  getLocale: () => Promise.resolve("en"),
}));
vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/di", () => ({
  getMutateRecordInteractor: () => ({ invoke: mocks.mutate }),
  getGetRecordInteractor: () => ({ invoke: mocks.read }),
  getDeleteTrashPermanentlyInteractor: () => ({ invoke: mocks.deletePermanently }),
  getEmptyTrashInteractor: () => ({ invoke: mocks.empty }),
}));

const { mutateRecordV2Tool } = await import("../record-model.mcp-tools");
const { manageTrashTool } = await import("../trash.mcp-tools");
const { MutateRecordSchema } = await import("@/features/records/record-query.schema");

const HASH = "a".repeat(64);

function ref() {
  return { typeId: randomUUID(), recordId: randomUUID() };
}

function deletion(mutation: Record<string, unknown>) {
  return { expectedRevision: 1, idempotencyKey: randomUUID(), mutation };
}

function issueMessages(result: { success: boolean; error?: { issues: Array<{ message: string }> } }) {
  return result.error?.issues.map((issue) => issue.message).join(" ") ?? "";
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mutate.mockResolvedValue({ ok: true, data: { status: "completed", refs: [] } });
  mocks.deletePermanently.mockResolvedValue({ ok: true, data: { deletedItemIds: [], pendingItemIds: [] } });
  mocks.empty.mockResolvedValue({ ok: true, data: { deletedItemIds: [], pendingItemIds: [] } });
});

describe("manage_trash permanent deletion", () => {
  it.each([
    ["delete_permanently", { itemIds: [randomUUID()] }, "the same itemIds"],
    ["empty", {}, "all: true"],
  ])("refuses %s without expectedImpactHash and points to preview", (action, extra, scope) => {
    const parsed = manageTrashTool.inputSchema.safeParse({ action, ...extra });
    expect(parsed.success).toBe(false);
    expect(issueMessages(parsed)).toContain("expectedImpactHash is required");
    expect(issueMessages(parsed)).toContain("action preview");
    expect(issueMessages(parsed)).toContain(scope);
  });

  it("refuses an empty impact hash before any interactor runs", async () => {
    expect(manageTrashTool.inputSchema.safeParse({ action: "empty", expectedImpactHash: "" }).success).toBe(false);
    const result = await manageTrashTool.execute({ action: "empty" });
    expect(result).toMatchObject({ text: expect.stringContaining("expectedImpactHash is required for empty") });
    expect(mocks.empty).not.toHaveBeenCalled();
  });

  it("passes the previewed hash through to the interactor", async () => {
    const itemIds = [randomUUID()];
    const input = manageTrashTool.inputSchema.parse({
      action: "delete_permanently",
      itemIds,
      expectedImpactHash: HASH,
    });
    await manageTrashTool.execute(input);
    expect(mocks.deletePermanently).toHaveBeenCalledWith({ itemIds, expectedImpactHash: HASH });
  });

  it("keeps restore and preview free of a hash", () => {
    expect(manageTrashTool.inputSchema.safeParse({ action: "preview", all: true }).success).toBe(true);
    expect(manageTrashTool.inputSchema.safeParse({ action: "restore", batchId: randomUUID() }).success).toBe(true);
  });

  it("documents the required hash in the schema and the description", () => {
    expect(manageTrashTool.inputSchema.shape.expectedImpactHash.description).toContain(
      "Required for delete_permanently and empty",
    );
    expect(manageTrashTool.description).toContain("refused without that impactHash");
  });
});

describe("mutate_crm_record permanent deletion", () => {
  it.each([
    ["delete", () => ({ action: "delete", ref: ref(), expectedVersion: 1, permanent: true })],
    ["deleteMany", () => ({ action: "deleteMany", targets: [{ ref: ref(), expectedVersion: 1 }], permanent: true })],
  ])("refuses a permanent %s without expectedImpactHash and points to preview_crm_deletion", (_name, mutation) => {
    const parsed = mutateRecordV2Tool.inputSchema.safeParse(deletion(mutation()));
    expect(parsed.success).toBe(false);
    expect(issueMessages(parsed)).toContain("expectedImpactHash is required with permanent: true");
    expect(issueMessages(parsed)).toContain("preview_crm_deletion");
  });

  it("refuses at execute as well, so no interactor runs", async () => {
    const input = MutateRecordSchema.parse(
      deletion({ action: "delete", ref: ref(), expectedVersion: 1, permanent: true }),
    );
    const result = await mutateRecordV2Tool.execute(input);
    expect(result).toMatchObject({ text: expect.stringContaining("preview_crm_deletion") });
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("accepts a permanent delete with the previewed hash and a Trash delete without one", async () => {
    const permanent = mutateRecordV2Tool.inputSchema.parse(
      deletion({ action: "delete", ref: ref(), expectedVersion: 1, permanent: true, expectedImpactHash: HASH }),
    );
    await mutateRecordV2Tool.execute(permanent);
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(
      mutateRecordV2Tool.inputSchema.safeParse(deletion({ action: "delete", ref: ref(), expectedVersion: 1 })).success,
    ).toBe(true);
  });

  it("leaves the shared schema that REST and n8n use unchanged", () => {
    expect(
      MutateRecordSchema.safeParse(deletion({ action: "delete", ref: ref(), expectedVersion: 1, permanent: true }))
        .success,
    ).toBe(true);
  });

  it("says in the description that permanent deletes need the preview hash", () => {
    expect(mutateRecordV2Tool.description).toContain("requires expectedImpactHash");
  });
});
