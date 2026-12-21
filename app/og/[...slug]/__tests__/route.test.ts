import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  generateOgImage: vi.fn((props: unknown) => props),
  imageResponse: vi.fn(),
}));

vi.mock("next/og", () => ({
  ImageResponse: vi.fn(function ImageResponse(element: unknown, options: unknown) {
    mocks.imageResponse(element, options);
  }),
}));
vi.mock("../../generate-og-image", () => ({ generateOgImage: mocks.generateOgImage }));

import { GET } from "../route";

describe("OG image route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lets the CDN keep a rendered image, so a repeated unfurl runs no function", async () => {
    await GET(new Request("https://customermates.com/og/image.png?title=Pricing"));

    const options = mocks.imageResponse.mock.calls[0][1] as { headers: Record<string, string> };
    expect(options.headers["Cache-Control"]).toMatch(/s-maxage=\d+/u);
    expect(options.headers["Cache-Control"]).toMatch(/^public,/u);
  });

  it("caps the title and description it renders", async () => {
    const long = "x".repeat(5000);
    await GET(new Request(`https://customermates.com/og/image.png?title=${long}&description=${long}`));

    const props = mocks.generateOgImage.mock.calls[0][0] as { title: string; description: string };
    expect(props.title.length).toBeLessThanOrEqual("Customermates - ".length + 120);
    expect(props.description).toHaveLength(240);
  });

  it("keeps the default title when none is given", async () => {
    await GET(new Request("https://customermates.com/og/image.png"));

    expect(mocks.generateOgImage.mock.calls[0][0]).toMatchObject({ title: "Customermates", description: undefined });
  });
});
