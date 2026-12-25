import type { Root } from "react-dom/client";
import type { RecordPresentationResult } from "@/features/records/get-record-presentation.interactor";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ capture: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("next-intl", () => {
  const translate = (key: string) => key;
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
