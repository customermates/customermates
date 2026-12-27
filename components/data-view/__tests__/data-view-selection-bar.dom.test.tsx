import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { count?: number }) => (values ? `${key}:${values.count}` : key),
}));

import { DataViewSelectionBar } from "../data-view-selection-bar";

const store = observable({
  supportsSelection: true,
  selectedCount: 0,
  selectedOffViewCount: 0,
  get hasSelection() {
    return this.selectedCount > 0;
  },
  clearSelection() {
    this.selectedCount = 0;
  },
});

let host: HTMLDivElement;
let root: Root;

const announced = () => host.querySelector('[role="status"]');

function chooseTwo() {
  act(() => {
    runInAction(() => {
      store.selectedCount = 2;
    });
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  runInAction(() => store.clearSelection());
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <section>
        <DataViewSelectionBar busy={false} data-bar="" store={store as unknown as BaseDataViewStore<HasId>}>
          <button type="button">Delete</button>
        </DataViewSelectionBar>

        <button disabled aria-checked="false" role="checkbox" type="button" />

        <button aria-checked="false" id="select-all" role="checkbox" type="button" />
      </section>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the bar over a list with chosen rows", () => {
  it("says how many rows are chosen in a place that was there before the bar", () => {
    const place = announced();
    expect(place?.textContent).toBe("");
    expect(host.querySelector("[data-bar]")).toBeNull();

    chooseTwo();

    expect(announced()).toBe(place);
    expect(place?.textContent).toBe("MassActions.selectedCount:2");
    expect(host.querySelector("[data-bar]")).not.toBeNull();
  });

  it("gives the keyboard back to the boxes of the list when the choice is cleared", async () => {
    chooseTwo();
    const clear = host.querySelector<HTMLButtonElement>('[aria-label="Common.actions.clear"]');
    clear?.focus();

    await act(async () => {
      clear?.click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(host.querySelector("[data-bar]")).toBeNull();
    expect(document.activeElement?.id).toBe("select-all");
  });
});
