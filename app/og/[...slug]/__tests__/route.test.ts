import { beforeEach, describe, expect, it, vi } from "vitest";

const rendered = vi.hoisted(() => ({ images: [] as Array<{ title: string; description?: string }> }));

vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(element: { props: { title: string; description?: string } }, options: { headers?: HeadersInit }) {
      rendered.images.push({ title: element.props.title, description: element.props.description });
      super("png", { headers: { "content-type": "image/png", ...options.headers } });
    }
  },
}));
vi.mock("../../generate-og-image", () => ({
  generateOgImage: (props: { title: string; description?: string }) => ({ props }),
}));
vi.mock("../../page-image-paths", () => ({
  isPageImagePath: (path: string) => Promise.resolve(!path.includes("Someone")),
}));
vi.mock("node:fs/promises", () => ({ readFile: () => Promise.resolve("") }));
vi.mock("@/core/network/request-address", () => ({
  requestAddress: (request: Request) => request.headers.get("x-test-address"),
}));

import { GET } from "../route";

import { ogImagePath } from "@/core/seo/og-image-url";

const BASE = "https://customermates.com";

function get(path: string, address = "203.0.113.1") {
  return GET(new Request(`${BASE}${path}`, { headers: { "x-test-address": address } }));
}

describe("Open Graph image route", () => {
  beforeEach(() => {
    rendered.images.length = 0;
  });

  it("renders the path pages link and lets the CDN keep it until the next deployment", async () => {
    const response = await get(ogImagePath("Pricing", "Plans and pricing"), "203.0.113.10");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800",
    );
    expect(rendered.images).toEqual([{ title: "Customermates - Pricing", description: "Plans and pricing" }]);
  });

  it("accepts the parameters in either order", async () => {
    const response = await get("/og/image.png?description=Plans+and+pricing&title=Pricing", "203.0.113.11");

    expect(response.status).toBe(200);
  });

  it("redirects any other spelling to the normalized path without rendering", async () => {
    const long = "A".repeat(5_000);
    for (const path of [
      `/og/image.png?title=${long}&description=${long}`,
      "/og/image.png?title=Pricing%0A%0A&description=Plans+and+pricing",
      "/og/image.png?title=Pricing&description=Plans+and+pricing&nonce=1",
      "/og/image.png?title=Pricing&title=Other",
      "/og/other.png?title=Pricing&description=Plans+and+pricing",
      "/og/image.png",
    ]) {
      const response = await get(path, "203.0.113.12");
      const text = new URL(`${BASE}${path}`).searchParams;
      expect(response.status, path).toBe(308);
      expect(response.headers.get("location"), path).toBe(
        ogImagePath(text.get("title") ?? "", text.get("description") ?? undefined),
      );
    }
    expect(rendered.images).toEqual([]);
    expect((await get("/og/image.png?title=Customermates", "203.0.113.12")).status).toBe(200);
  });

  it("answers a text of no own page with the ordinary picture and draws nothing", async () => {
    const response = await get(ogImagePath("Someone else's text", "Plans and pricing"), "203.0.113.13");

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/og/image.png?title=Customermates");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600, s-maxage=86400");
    expect(rendered.images).toEqual([]);
    expect((await get("/og/image.png?title=Customermates", "203.0.113.13")).status).toBe(200);
  });

  it("limits renders per visitor and leaves other visitors alone", async () => {
    for (let index = 0; index < 60; index++)
      expect((await get(ogImagePath(`Page ${index}`), "203.0.113.20")).status).toBe(200);

    const limited = await get(ogImagePath("Page 61"), "203.0.113.20");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(limited.headers.get("cache-control")).toBe("no-store");
    expect((await get(ogImagePath("Page 61"), "203.0.113.21")).status).toBe(200);
  });
});
