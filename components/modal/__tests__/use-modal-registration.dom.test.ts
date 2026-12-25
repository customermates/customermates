import type { RootStore } from "@/core/stores/root.store";

import { act, createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { useRootStore } from "@/core/stores/root-store.provider";
import { WorkspaceVisit } from "@/tests/helpers/workspace-visit";

import { useModalRegistration } from "../use-modal-registration";

class NoteStore extends BaseModalStore<{ note: string }> {
  constructor(rootStore: RootStore) {
    super(rootStore, { note: "" }, undefined, { register: false });
  }
}

let shown: NoteStore;
let visit: WorkspaceVisit;

function NotePage() {
  const rootStore = useRootStore();
  const [store] = useState(() => new NoteStore(rootStore));
  useModalRegistration(store);
  shown = store;
  return null;
}

beforeEach(() => {
  visit = new WorkspaceVisit(() => ({}));
});

afterEach(() => visit.end());

describe("the window of a page", () => {
  it("is known to the workspace while its page is there, and only once", async () => {
    await visit.open("/notes", createElement(NotePage));
    expect([...visit.windows]).toEqual([shown]);

    await visit.leave();
    expect(visit.windows.size).toBe(0);
  });

  it("is closed on the way to another page", async () => {
    await visit.open("/notes", createElement(NotePage));
    act(() => shown.open());
    expect(visit.openWindows).toEqual([shown]);

    await visit.leave();
    expect(shown.isOpen).toBe(false);
  });
});
