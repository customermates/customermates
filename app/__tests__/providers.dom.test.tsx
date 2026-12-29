import type { Root } from "react-dom/client";

import { Suspense, act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("fumadocs-ui/provider/next", () => import("fumadocs-ui/provider/base"));

import { Providers } from "../providers";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const SHOWN_PAGE = "<!--$--><p>Page</p><!--/$-->";
const WAITING_PAGE = '<!--$~--><template id="B:0"></template><p>Loading</p><!--/$-->';

let root: Root | undefined;

beforeEach(() => {
  const systemIsDark = { matches: true, addListener: () => undefined, removeListener: () => undefined };
  vi.stubGlobal("matchMedia", () => systemIsDark);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  localStorage.clear();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it.each(["light", "dark", "system"])("builds a waiting page once with the theme %s on a dark system", (theme) => {
  localStorage.setItem("theme", theme);
  const app = (
    <Providers displayLanguage="en">
      <main>
        <Suspense fallback={<p>Loading</p>}>
          <p>Page</p>
        </Suspense>
      </main>
    </Providers>
  );
  const host = document.createElement("div");
  host.innerHTML = renderToString(app).replace(SHOWN_PAGE, WAITING_PAGE);
  document.body.append(host);

  act(() => {
    root = hydrateRoot(host, app);
  });

  expect(host.innerHTML).toContain(WAITING_PAGE);
});
