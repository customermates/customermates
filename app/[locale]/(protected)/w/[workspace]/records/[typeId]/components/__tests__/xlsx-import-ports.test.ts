import type { ImportRecordsInput } from "@/features/data-transfer/record-transfer.schema";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ getRecordEditorAction: vi.fn(), importRecordsAction: vi.fn() }));

vi.mock("../../../actions", () => ({
  getRecordChoicesAction: vi.fn(),
  getRecordEditorAction: actions.getRecordEditorAction,
  importRecordsAction: actions.importRecordsAction,
  queryRecordsAction: vi.fn(),
}));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({ getUsersAction: vi.fn() }));

import { COMPANY, companyName, model } from "@/features/data-transfer/import/xlsx/__tests__/xlsx-fixture";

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

describe("linked list of a spreadsheet import", () => {
  const readList = () => xlsxImportPorts("Import failed", "Interrupted").readList(COMPANY);

  it.each([
    [["readAll", "create"], companyName.id],
    [["readAll", "update"], null],
  ])("takes new names only from a person who may create records there: %s", async (permittedActions, nameFieldId) => {
    actions.getRecordEditorAction.mockResolvedValue({ ok: true, data: { model, permittedActions } });
    expect(await readList()).toEqual({ label: "Companies", nameFieldId });
    expect(actions.getRecordEditorAction).toHaveBeenLastCalledWith({ typeId: COMPANY });
  });

  it("is unknown to a person who may not see it", async () => {
    actions.getRecordEditorAction.mockResolvedValue({ ok: false, code: "recordTypeNotFound" });
    expect(await readList()).toBeNull();
  });
});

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

  describe("while the server is still storing the batch", () => {
    const busy = { ok: false, code: "serviceBusy", retryable: true, error: { errors: ["The server is busy."] } };

    it("waits as long as a batch may run and takes the result the server has kept", async () => {
      const lockWait = 5_000;
      const longestBatch = 120_000;
      const start = Date.now();
      actions.importRecordsAction
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockImplementation(
          () =>
            new Promise((resolve) =>
              setTimeout(
                () => resolve(Date.now() - start < longestBatch ? busy : { ok: true, data: stored }),
                lockWait,
              ),
            ),
        );

      expect(await importRecords()).toEqual({ ok: true, data: stored });
      expect(Date.now() - start).toBeGreaterThanOrEqual(longestBatch);
      expect(new Set(actions.importRecordsAction.mock.calls.map(([batch]) => batch))).toEqual(new Set([input]));
    });

    it("asks again when the server could not begin the repeated batch", async () => {
      const notBegun = { ok: false, code: "recordTransactionEnded", error: { errors: ["Nothing was saved."] } };
      actions.importRecordsAction
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(notBegun)
        .mockResolvedValueOnce({ ok: true, data: stored });
      expect(await importRecords()).toEqual({ ok: true, data: stored });

      actions.importRecordsAction.mockReset();
      actions.importRecordsAction.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(notBegun);
      expect(await importRecords()).toEqual({ ok: false, message: "Interrupted", fatal: true });
      expect(actions.importRecordsAction).toHaveBeenCalledTimes(4);
    });

    it("says that the batch may be stored when the server stays busy", async () => {
      actions.importRecordsAction.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(busy);

      expect(await importRecords()).toEqual({ ok: false, message: "Interrupted", fatal: true });
      expect(actions.importRecordsAction).toHaveBeenCalledTimes(10);
    });

    it("takes a refusal of the repeated batch as the answer", async () => {
      actions.importRecordsAction.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue({
        ok: false,
        code: "recordValueInvalid",
        error: { errors: ["A value is not valid."] },
      });

      expect(await importRecords()).toEqual({ ok: false, message: "A value is not valid.", fatal: false });
      expect(actions.importRecordsAction).toHaveBeenCalledTimes(2);
    });

    it("does not wait when the connection was never lost", async () => {
      actions.importRecordsAction.mockResolvedValue(busy);

      expect(await importRecords()).toEqual({ ok: false, message: "The server is busy.", fatal: false });
      expect(actions.importRecordsAction).toHaveBeenCalledOnce();
    });
  });

  it("stops at once when the server fails", async () => {
    actions.importRecordsAction.mockRejectedValue(new Error("Unavailable"));

    expect(await importRecords()).toEqual({ ok: false, message: "Import failed", fatal: true });
    expect(actions.importRecordsAction).toHaveBeenCalledOnce();
  });
});
