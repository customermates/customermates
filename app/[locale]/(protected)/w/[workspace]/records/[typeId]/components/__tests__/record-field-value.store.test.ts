import type { RootStore } from "@/core/stores/root.store";
import type { RecordFieldView, RecordScalar } from "@/features/records/record-model.schema";
import type { RecordRow } from "@/features/records/record-presentation";

import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const sendRecordFileBytes = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/records/record-file-upload", () => ({ sendRecordFileBytes }));

import { RecordFieldValueStore } from "../record-field-value.store";

const rootStore = {
  localeStore: { getTranslation: (key: string) => key },
} as unknown as RootStore;

function field(valueType: RecordFieldView["valueType"]): RecordFieldView {
  return {
    id: "2b9d6f0e-4c1a-4d3b-8e7f-5a6b7c8d9e01",
    typeId: "6c3e1a2b-9d8f-4e7a-b6c5-d4e3f2a1b0c9",
    label: "Website",
    valueType,
    ...(valueType === "currency" ? { format: { currency: "EUR" } } : {}),
    behavior: { kind: "input" },
    required: false,
    archived: false,
    publishedSummary: false,
    options: [],
    position: 0,
  };
}

describe("inline record field validation", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["url", "not a url", "Common.errors.invalidUrl"],
    ["number", "twelve", "Common.errors.recordNumberInvalid"],
    ["number", "1e5", "Common.errors.recordNumberInvalid"],
    ["currency", "12,50 EUR", "Common.errors.recordNumberInvalid"],
    ["date", "tomorrow", "Common.errors.recordDateInvalid"],
  ] as const)(
    "says once in our own words what is wrong with an invalid %s value of %s and keeps it unsaved",
    async (valueType, value, message) => {
      const save = vi.fn();
      const done = vi.fn();
      const store = new RecordFieldValueStore(rootStore, field(valueType), undefined, save, done);
      store.onChange("value", value);

      await store.apply(false);

      expect(toast.error).toHaveBeenCalledExactlyOnceWith(message);
      expect(store.getError("value")).toEqual([message]);
      expect(save).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
    },
  );

  it("shows one toast for a value the server rejects", async () => {
    const save = vi.fn().mockResolvedValue({ saved: false, invalid: ["Enter a valid URL."] });
    const done = vi.fn();
    const store = new RecordFieldValueStore(rootStore, field("url"), undefined, save, done);
    store.onChange("value", "https://example.com");

    await store.apply(false);

    expect(save).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("Enter a valid URL.");
    expect(store.getError("value")).toEqual(["Enter a valid URL."]);
    expect(store.hasUnsavedChanges).toBe(true);
    expect(done).not.toHaveBeenCalled();
  });

  it.each([false, true])("marks a successful save clean before closing, including clear=%s", async (clear) => {
    const save = vi.fn().mockResolvedValue({ saved: true });
    const done = vi.fn(() => expect(store.hasUnsavedChanges).toBe(false));
    const store = new RecordFieldValueStore(rootStore, field("text"), "Before", save, done);
    store.onChange("value", "After");

    await store.apply(clear);

    expect(save).toHaveBeenCalledExactlyOnceWith(clear ? null : { kind: "text", value: "After" });
    expect(done).toHaveBeenCalledOnce();
    expect(store.isLoading).toBe(false);
  });

  it.each([
    ["saves a file cell with the file that was still uploading", true, [{ kind: "file", value: ["one", "two"] }]],
    ["keeps a file cell open when the upload fails", false, []],
  ])("%s", async (_name, ok, saved) => {
    const save = vi.fn().mockResolvedValue({ saved: true });
    const store = new RecordFieldValueStore(rootStore, { ...field("file"), multiple: true }, ["one"], save, vi.fn());
    const transfer = Promise.withResolvers<{ ok: boolean }>();
    sendRecordFileBytes.mockReturnValue({ done: transfer.promise, abort: vi.fn() });
    store.uploads.add([new File(["%PDF"], "two.pdf")], {
      room: 1,
      refusal: "Too many files",
      failure: "Upload failed",
      start: () =>
        Promise.resolve({
          ok: true,
          data: { fileId: "two", upload: { url: "", method: "PUT" as const, headers: {}, expiresAt: "" } },
        }),
      complete: (fileId) => Promise.resolve({ ok: true, data: fileId }),
      completed: (fileId) => store.onChange("value", ["one", fileId]),
    });
    expect(store.hasUnsavedChanges).toBe(true);

    const saving = store.apply(false);
    transfer.resolve({ ok });
    await saving;

    expect(save.mock.calls).toEqual(saved.map((value) => [value]));
    expect(store.isLoading).toBe(false);
  });
});

describe("inline record field and what others change in the meantime", () => {
  beforeEach(() => vi.clearAllMocks());

  function rowWith(value: RecordScalar) {
    return { fields: [{ fieldId: field("text").id, result: { state: "value", value } }] } as unknown as RecordRow;
  }

  it("asks nothing about the own amount that the database writes in another way", async () => {
    const save = vi.fn().mockResolvedValue({ saved: true });
    let row: RecordRow | null = null;
    const store = new RecordFieldValueStore(rootStore, field("currency"), undefined, save, vi.fn(), () => row);
    store.onChange("value", "12.50");
    await store.apply(false);

    row = rowWith({ kind: "decimal", value: "12.5", currency: "EUR" });
    store.onChange("value", "13");
    await store.apply(false);

    expect(store.asksWhichValue).toBe(false);
    expect(save).toHaveBeenLastCalledWith({ kind: "decimal", value: "13", currency: "EUR" });
  });

  it("asks nothing about the second own value that was on its way when the first one was saved", async () => {
    const answers: ((outcome: { saved: boolean }) => void)[] = [];
    const save = vi.fn(() => new Promise<{ saved: boolean }>((resolve) => answers.push(resolve)));
    let row: RecordRow | null = null;
    const store = new RecordFieldValueStore(rootStore, field("text"), "Before", save, vi.fn(), () => row);
    const write = (value: string) => {
      store.reopen();
      store.onChange("value", value);
      return store.apply(false);
    };
    const first = write("First");
    const second = write("Second");
    answers[0]({ saved: true });
    await first;

    row = rowWith({ kind: "text", value: "Second" });
    const third = write("Third");

    expect(store.asksWhichValue).toBe(false);
    answers.slice(1).forEach((answer) => answer({ saved: true }));
    await Promise.all([second, third]);
    expect(save).toHaveBeenLastCalledWith({ kind: "text", value: "Third" });
  });

  it("asks when somebody puts back the value that stood there before the own one", async () => {
    const save = vi.fn().mockResolvedValue({ saved: true });
    let row: RecordRow | null = null;
    const store = new RecordFieldValueStore(rootStore, field("text"), "Before", save, vi.fn(), () => row);
    store.onChange("value", "Mine");
    await store.apply(false);

    row = rowWith({ kind: "text", value: "Before" });
    store.onChange("value", "Mine again");
    const saving = store.apply(false);

    expect(store.asksWhichValue).toBe(true);
    store.chooseValue(null);
    await saving;
    expect(save).toHaveBeenCalledOnce();
  });
});
