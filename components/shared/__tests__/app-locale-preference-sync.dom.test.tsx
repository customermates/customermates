import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ locale: "en", pathname: "/", leavePage: vi.fn() }));

vi.mock("next-intl", () => ({ useLocale: () => page.locale }));
vi.mock("@/core/browser/leaving-page", () => ({ leavePage: page.leavePage }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => page.pathname, useWorkspaceSlug: () => null }));

import { AppLocalePreferenceSync } from "../app-locale-preference-sync";

let root: Root;

function open(pathname: string, displayLanguage: string) {
  page.pathname = pathname;
  window.history.replaceState({}, "", `/${page.locale}${pathname}`);
  act(() => root.render(<AppLocalePreferenceSync displayLanguage={displayLanguage} />));
}

beforeEach(() => {
  page.leavePage.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  window.history.replaceState({}, "", "/");
});

describe("AppLocalePreferenceSync", () => {
  it("takes a page of the app to the language of the account", () => {
    open("/auth/invitation", "de");

    expect(page.leavePage).toHaveBeenCalledOnce();
    expect(String(page.leavePage.mock.calls[0][0])).toContain("/de/auth/invitation");
  });

  it.each(["/f/form-token", "/book/page-token", "/book/manage/booking-token", "/p/view-token"])(
    "leaves %s in the language of its link, because a form with its own language would lead back there without end",
    (pathname) => {
      open(pathname, "de");

      expect(page.leavePage).not.toHaveBeenCalled();
    },
  );
});
