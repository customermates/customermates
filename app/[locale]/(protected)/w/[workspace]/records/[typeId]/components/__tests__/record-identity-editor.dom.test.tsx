import type { Root } from "react-dom/client";
import type { RecordEditorStore } from "../record-editor.store";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../record-channels", () => ({ RecordChannels: () => null }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => ({
  searchRecordChannelsAction: vi.fn(),
  checkRecordIdentityAction: vi.fn(),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/inbox/actions", () => ({ resolveProviderProfileAction: vi.fn() }));

import { RecordChannelPopover } from "../record-identity-editor";

const editor = {
  form: { id: "record", identities: [] },
  presentation: { typeId: "contact" },
  isDisabled: false,
  rootStore: { userStore: { can: () => false } },
} as unknown as RecordEditorStore;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<RecordChannelPopover editor={editor} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("the field that adds a phone number, email address or profile", () => {
  it("keeps the keyboard when Escape closes its suggestions", () => {
    const input = container.querySelector("input");
    act(() => input?.focus());
    expect(document.activeElement).toBe(input);

    act(() => {
      input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });

    expect(document.activeElement).toBe(input);
  });
});
