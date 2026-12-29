import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { Suspense, act, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it } from "vitest";

import { TopBarActionsProvider } from "../topbar-actions-context";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function Shell({ children }: { children: ReactNode }) {
  const [refreshes, setRefreshes] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setRefreshes((count) => count + 1)}>
        {refreshes}
      </button>

      <TopBarActionsProvider>{children}</TopBarActionsProvider>
    </>
  );
}

it("does not build a page again that has arrived but is not shown yet when the shell renders again", () => {
  const shell = (
    <Shell>
      <main>
        <Suspense fallback={<p>Loading</p>}>
          <p>Page</p>
        </Suspense>
      </main>
    </Shell>
  );
  const host = document.createElement("div");
  const arrived = '<!--$~--><template id="B:0"></template><p>Loading</p><!--/$-->';
  host.innerHTML = renderToString(shell).replace("<!--$--><p>Page</p><!--/$-->", arrived);
  document.body.append(host);
  act(() => {
    root = hydrateRoot(host, shell);
  });
  expect(host.innerHTML).toContain(arrived);

  act(() => host.querySelector("button")?.click());

  expect(host.querySelector("button")?.textContent).toBe("1");
  expect(host.innerHTML).toContain(arrived);
});
