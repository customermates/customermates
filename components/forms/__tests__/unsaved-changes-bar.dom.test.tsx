import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ navigationGuard: {} }) }));

import { UnsavedChangesBar } from "../unsaved-changes-bar";

let root: Root;
let host: HTMLDivElement;

const show = (dirty: boolean) =>
  act(() => root.render(<UnsavedChangesBar creating dirty={dirty} onCancel={vi.fn()} onSave={vi.fn()} />));
const announced = () => [...host.querySelectorAll('[aria-live], [role="status"]')].map((region) => region.textContent);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("what the bar with cancel and save announces", () => {
  it("is nothing when a form opens", () => {
    show(false);

    expect(host.querySelectorAll("button")).toHaveLength(2);
    expect(announced().join("")).toBe("");
  });

  it("is only the sentence once something was changed", () => {
    show(false);
    show(true);

    expect(announced()).toEqual(["Common.unsavedChanges"]);
  });
});
