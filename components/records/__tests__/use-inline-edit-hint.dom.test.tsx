import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useInlineEditHint } from "../use-inline-edit-hint";

function Editor({ enabled }: { enabled: boolean }) {
  return useInlineEditHint(enabled) ? "hint" : "none";
}

function open(enabled: boolean) {
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(<Editor enabled={enabled} />));
  const text = host.textContent;
  act(() => root.unmount());
  return text;
}

describe("useInlineEditHint", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.localStorage.clear();
  });

  it("is there with the first drawing, so that the cell does not grow after it was moved into view", () => {
    expect(renderToStaticMarkup(<Editor enabled />)).toBe("hint");
  });

  it("shows for the first three editors that take several lines, and for no other", () => {
    expect(open(false)).toBe("none");
    for (const shown of ["hint", "hint", "hint", "none"]) expect(open(true)).toBe(shown);
  });
});
