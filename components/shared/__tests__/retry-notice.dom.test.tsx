import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import { RetryNotice } from "../retry-notice";

let host: HTMLDivElement;
let root: Root;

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

it("says what failed where a screen reader hears it, and tries again", () => {
  const retry = vi.fn();
  act(() => root.render(<RetryNotice message="The events could not be loaded." onRetry={retry} />));

  const notice = host.querySelector('[role="alert"]');
  expect(notice?.textContent).toContain("The events could not be loaded.");
  const button = notice?.querySelector("button");
  expect(button?.type).toBe("button");
  expect(button?.textContent).toBe("ErrorCard.retry");
  act(() => button?.click());
  expect(retry).toHaveBeenCalledOnce();
});
