import type { ImportRecordsInput } from "@/features/data-transfer/record-transfer.schema";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ importRecordsAction: vi.fn() }));

vi.mock("../../../actions", () => ({
  getRecordChoicesAction: vi.fn(),
  importRecordsAction: actions.importRecordsAction,
  queryRecordsAction: vi.fn(),
}));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({ getUsersAction: vi.fn() }));

import { xlsxImportPorts } from "../xlsx-import-ports";

const input = { mode: "create", idempotencyKey: "session:1" } as ImportRecordsInput;
const stored = { created: 100, updated: 0, linked: 0, unlinked: 0, schemaRevision: 7 };

async function importRecords() {
  const result = xlsxImportPorts("Import failed", "Interrupted").importRecords(input);
  await vi.runAllTimersAsync();
  return await result;
}

beforeEach(() => {
  vi.useFakeTimers();
  actions.importRecordsAction.mockReset();
});

afterEach(() => vi.useRealTimers());

describe("spreadsheet import over an unsteady connection", () => {
  it("asks for the same batch again and takes the result the server has kept", async () => {
    actions.importRecordsAction
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new Error("The batch is still being stored"))
      .mockResolvedValueOnce({ ok: true, data: stored });

    expect(await importRecords()).toEqual({ ok: true, data: stored });
    expect(actions.importRecordsAction.mock.calls).toEqual([[input], [input], [input]]);
  });

  it("says that the batch may be stored when the connection stays away", async () => {
    actions.importRecordsAction.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await importRecords()).toEqual({ ok: false, message: "Interrupted", fatal: true });
    expect(actions.importRecordsAction).toHaveBeenCalledTimes(4);
  });

  it("stops at once when the server fails", async () => {
    actions.importRecordsAction.mockRejectedValue(new Error("Unavailable"));

    expect(await importRecords()).toEqual({ ok: false, message: "Import failed", fatal: true });
    expect(actions.importRecordsAction).toHaveBeenCalledOnce();
  });
});
