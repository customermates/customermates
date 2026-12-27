import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(request.headers) }));

import { useIsMobile } from "@/hooks/use-is-mobile";
import { useIsWiderThan } from "@/hooks/use-media-query";

import ProtectedLayout from "../layout";

function Screen() {
  return `${useIsWiderThan("sm") ? "wide" : "narrow"} ${useIsMobile() ? "phone" : "computer"}`;
}

const firstDrawing = async (hint: string) => {
  request.headers = new Headers({ "sec-ch-ua-mobile": hint });
  return renderToStaticMarkup(await ProtectedLayout({ children: <Screen /> }));
};

describe("the layout of the signed-in app", () => {
  it("lets the server draw for the device that asks", async () => {
    expect(await firstDrawing("?1")).toBe("narrow phone");
    expect(await firstDrawing("?0")).toBe("wide computer");
  });

  it("leaves the public pages, which stand outside of it, at a wide screen", () => {
    request.headers = new Headers({ "sec-ch-ua-mobile": "?1" });
    expect(renderToStaticMarkup(<Screen />)).toBe("wide computer");
  });
});
