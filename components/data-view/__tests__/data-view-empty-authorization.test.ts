import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { DataViewEmpty } from "../data-view-empty";

vi.mock("mobx-react-lite", () => ({ observer: <T>(component: T) => component }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

type Item = HasId;

function store(canManage: boolean, canCreate = canManage, recordLabels?: object): BaseDataViewStore<Item> {
  return {
    canCreate,
    canManage,
    entityType: undefined,
    recordLabels,
    setQueryOptions: vi.fn(),
  } as unknown as BaseDataViewStore<Item>;
}

function render(canManage: boolean) {
  return renderToStaticMarkup(
    createElement(DataViewEmpty<Item>, {
      addLabel: "New record",
      background: createElement("div", { "data-test-background": true }),
      descriptor: { body: "Empty description", title: "Empty title" },
      reason: "true-empty",
      store: store(canManage),
      onAdd: vi.fn(),
    }),
  );
}

describe("DataViewEmpty authorization", () => {
  it("renders the existing action for an authorized true-empty view", () => {
    const html = render(true);

    expect(html).toContain("data-page-state-action");
    expect(html).toContain('data-variant="secondary"');
    expect(html).toContain("New record");
    expect(html).toContain("<button");
  });

  it("does not render an action for a read-only true-empty view", () => {
    const html = render(false);

    expect(html).not.toContain("data-page-state-action");
    expect(html).not.toContain("New record");
    expect(html).not.toContain("<button");
  });

  it("tells a member who can edit but not create that adding is not allowed, without an action", () => {
    const html = renderToStaticMarkup(
      createElement(DataViewEmpty<Item>, {
        addLabel: "New project",
        background: createElement("div"),
        reason: "true-empty",
        store: store(true, false, { singular: "project", plural: "projects" }),
        onAdd: vi.fn(),
      }),
    );

    expect(html).toContain("Common.emptyState.readOnlyTitle");
    expect(html).toContain("Common.emptyState.readOnlyBody");
    expect(html).not.toContain("Common.emptyState.body");
    expect(html).not.toContain("<button");
  });
});
