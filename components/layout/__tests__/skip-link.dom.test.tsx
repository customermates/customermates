import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { MAIN_CONTENT_ID, SkipLink } from "../skip-link";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let root: Root | undefined;

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <>
        <SkipLink />

        <nav>
          <a href="#contacts">Contacts</a>
        </nav>

        <main id={MAIN_CONTENT_ID}>
          <button type="button">New contact</button>
        </main>
      </>,
    );
  });
  return {
    link: host.querySelector<HTMLAnchorElement>(`a[href="#${MAIN_CONTENT_ID}"]`),
    main: host.querySelector<HTMLElement>("main"),
    button: host.querySelector<HTMLElement>("main button"),
  };
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

describe("SkipLink", () => {
  it("leads the keyboard to the page and leaves the address as it is", () => {
    const { link, main } = mount();
    link?.focus();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });

    act(() => void link?.dispatchEvent(click));

    expect(document.activeElement).toBe(main);
    expect(click.defaultPrevented).toBe(true);
  });

  it("takes no focus for the page from a mouse afterwards", () => {
    const { link, main, button } = mount();
    act(() => link?.click());
    button?.focus();

    expect(main?.hasAttribute("tabindex")).toBe(false);
  });

  it("shows itself only while it has the keyboard", () => {
    expect(mount().link?.className).toContain("not-focus:sr-only");
  });
});
