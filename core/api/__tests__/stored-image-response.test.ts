import { beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.hoisted(() => ({ bookingImage: vi.fn(), brandLogo: vi.fn() }));

vi.mock("@/core/di", () => ({
  getReadBookingImageInteractor: () => ({ invoke: read.bookingImage }),
  getReadWorkspaceBrandLogoInteractor: () => ({ invoke: read.brandLogo }),
}));

import { GET as getBookingImage } from "@/app/api/booking/image/[key]/route";
import { GET as getBrandLogo } from "@/app/api/brand/logo/[key]/route";

const KEY = "synthetic_key_abcdefghijk";
const BYTES = new Uint8Array([137, 80, 78, 71, 13, 10]);

beforeEach(() => {
  vi.resetAllMocks();
});

describe.each([
  { image: "the picture of a booking page", get: getBookingImage, invoke: read.bookingImage },
  { image: "the logo of a workspace", get: getBrandLogo, invoke: read.brandLogo },
])("$image", ({ get, invoke }) => {
  const answer = () => get(new Request("https://app.example.com"), { params: Promise.resolve({ key: KEY }) });

  it("comes with its type and stays in every cache, because a new picture has a new key", async () => {
    invoke.mockResolvedValue({ bytes: BYTES, type: "image/png" });

    const response = await answer();

    expect(invoke).toHaveBeenCalledWith({ key: KEY });
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      "cache-control": "public, max-age=31536000, immutable",
      "content-length": "6",
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
    });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
  });

  it("answers 404 without a body for an unknown key, and no cache keeps that", async () => {
    invoke.mockResolvedValue(null);

    const response = await answer();

    expect(response.status).toBe(404);
    expect(Object.fromEntries(response.headers)).toEqual({
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    expect(await response.text()).toBe("");
  });

  it("says that the service is busy when no connection is free, and throws what nobody expects", async () => {
    invoke.mockRejectedValueOnce(Object.assign(new Error("no free connection"), { code: "P2024" }));
    expect((await answer()).status).toBe(429);

    invoke.mockRejectedValueOnce(new Error("The storage is gone"));
    await expect(answer()).rejects.toThrow("The storage is gone");
  });
});
