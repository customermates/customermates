import type { Root } from "react-dom/client";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ capture: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("next-intl", () => {
  const translate = (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key;
  return { useTranslations: () => translate };
});
vi.mock("sonner", () => ({ toast: harness.toast }));
vi.mock("@/core/errors/report-application-error", () => ({ captureApplicationError: harness.capture }));

import { useRecordExport } from "../use-record-export";

let root: Root;
let exportRecords: () => Promise<void>;

function Probe() {
  exportRecords = useRecordExport({ query: { typeId: "deal" } } as unknown as RecordPresentationResult);
  return null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("tells the reader that the export failed and reports why", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(null, { status: 500 }))),
  );
  await exportRecords();
  expect(harness.toast.error).toHaveBeenCalledExactlyOnceWith("DataTransfer.export.failed");
  expect(harness.capture).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "Record export failed (500)" }),
  );
});

it("names both limits when the list is too large for one export", async () => {
  const body = { error: { issues: [{ customCode: "recordExportTooLarge", message: "Too large" }] } };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body, { status: 400 })));
  await exportRecords();
  expect(harness.toast.error).toHaveBeenCalledExactlyOnceWith(
    'DataTransfer.export.tooLarge {"records":5000,"links":50000}',
  );
  expect(harness.capture).not.toHaveBeenCalled();
});

it.each([
  [
    "another refusal",
    () => Response.json({ error: { issues: [{ customCode: "permissionDenied" }] } }, { status: 403 }),
  ],
  ["an answer without JSON", () => new Response("Bad gateway", { status: 502 })],
])("keeps the general message for %s", async (_name, respond) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond()));
  await exportRecords();
  expect(harness.toast.error).toHaveBeenCalledExactlyOnceWith("DataTransfer.export.failed");
});
