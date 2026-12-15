import { afterEach, describe, expect, it } from "vitest";

import {
  forgetLoadedRemoteImages,
  isOwnImageSource,
  rememberLoadedRemoteImage,
  remoteImageHost,
  shouldLoadImageSource,
} from "../remote-image";

const ORIGIN = "https://crm.example.com";

afterEach(() => forgetLoadedRemoteImages());

describe("isOwnImageSource", () => {
  it.each([
    "/api/v1/files/file-1/content",
    "/api/w/acme/v1/files/file-1/content",
    "https://crm.example.com/api/v1/files/file-1/content",
    "files/a.png",
    "data:image/png;base64,iVBORw0KGgo=",
    "blob:https://crm.example.com/5d1c",
  ])("loads %s from the app itself", (src) => {
    expect(isOwnImageSource(src, ORIGIN)).toBe(true);
  });

  it.each([
    "https://tracker.example.net/pixel.png",
    "http://crm.example.com/a.png",
    "https://crm.example.com.evil.test/a.png",
    "//tracker.example.net/pixel.png",
    "/\\tracker.example.net/pixel.png",
    "/\t/tracker.example.net/pixel.png",
    "/\n/tracker.example.net/pixel.png",
    "\r//tracker.example.net/pixel.png",
    " \u0000//tracker.example.net/pixel.png",
  ])("treats %j as an outside host, the way a browser resolves it", (src) => {
    expect(isOwnImageSource(src, ORIGIN)).toBe(false);
    expect(isOwnImageSource(src, null)).toBe(false);
  });

  it("treats absolute addresses as outside hosts while the origin is unknown during a server render", () => {
    expect(isOwnImageSource("https://crm.example.com/api/v1/files/file-1/content", null)).toBe(false);
    expect(isOwnImageSource("/api/v1/files/file-1/content", null)).toBe(true);
  });
});

describe("remoteImageHost", () => {
  it("names the host of an outside image and falls back to the source", () => {
    expect(remoteImageHost("https://tracker.example.net:8443/pixel.png?id=1")).toBe("tracker.example.net:8443");
    expect(remoteImageHost("not a url")).toBe("not a url");
  });
});

describe("shouldLoadImageSource", () => {
  it("loads an outside image only after the viewer chose to load it", () => {
    const src = "https://tracker.example.net/pixel.png";
    expect(shouldLoadImageSource(src, ORIGIN)).toBe(false);
    rememberLoadedRemoteImage(src);
    expect(shouldLoadImageSource(src, ORIGIN)).toBe(true);
    expect(shouldLoadImageSource("https://tracker.example.net/other.png", ORIGIN)).toBe(false);
  });
});
