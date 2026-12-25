import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ navigationGuard: {} }) }));

import { UnsavedChangesBar } from "../unsaved-changes-bar";

let root: Root;
let host: HTMLDivElement;

const show = (form: { creating: boolean; dirty: boolean }) =>
  act(() => root.render(<UnsavedChangesBar {...form} onCancel={vi.fn()} onSave={vi.fn()} />));
const regions = () => [...host.querySelectorAll('[aria-live], [role="status"]')];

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
  it.each([
    ["a new form with its buttons", true, 2],
    ["a saved one without them", false, 0],
  ])("is nothing when %s opens, and only the sentence once something was changed", (_title, creating, buttons) => {
    show({ creating, dirty: false });
    const [region, ...others] = regions();
    expect(host.querySelectorAll("button")).toHaveLength(buttons);
    expect(others).toEqual([]);
    expect(region.textContent).toBe("");

    show({ creating, dirty: true });
    expect(host.querySelectorAll("button")).toHaveLength(2);
    expect(regions()).toEqual([region]);
    expect(region.textContent).toBe("Common.unsavedChanges");

    show({ creating, dirty: false });
    expect(regions()).toEqual([region]);
    expect(region.textContent).toBe("");
  });

  it("is read once, and not again in the bar", () => {
    show({ creating: true, dirty: true });

    const shown = [...host.querySelectorAll("*")].filter((element) => element.textContent === "Common.unsavedChanges");
    expect(shown.filter((element) => !element.closest('[aria-hidden="true"]'))).toEqual(regions());
  });
});
