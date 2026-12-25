import { randomBytes, randomUUID } from "node:crypto";

import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { publicFormToken } from "@/features/public-form/public-form-token";
import { publicLinkToken } from "@/features/public-link/public-link-token";

import { publicTokenPathWithoutTrailingPunctuation as cleanPath } from "../public-token-paths";

const SECRET = "test-secret-for-signed-links";

describe("public token links with sentence punctuation stuck to the token", () => {
  it("drops the full stop LinkedIn took into a booking link", () => {
    expect(cleanPath("/en/book/CnoXC1Gjvp20BzDhR15k__nb.")).toBe("/en/book/CnoXC1Gjvp20BzDhR15k__nb");
    expect(cleanPath("/book/CnoXC1Gjvp20BzDhR15k__nb.")).toBe("/book/CnoXC1Gjvp20BzDhR15k__nb");
  });

  it.each([
    ["/de/book/abc-_9,", "/de/book/abc-_9"],
    ["/de/book/manage/abc;", "/de/book/manage/abc"],
    ["/en/f/abc!", "/en/f/abc"],
    ["/en/p/abc%3F", "/en/p/abc"],
    ["/invitation/abc:", "/invitation/abc"],
    ["/en/book/abc).", "/en/book/abc"],
    ["/en/book/abc...", "/en/book/abc"],
    ["/en/book/abc]", "/en/book/abc"],
    ["/en/book/abc*", "/en/book/abc"],
    ["/en/book/abc%22", "/en/book/abc"],
    ["/en/book/abc%3E", "/en/book/abc"],
    ["/en/book/abc'", "/en/book/abc"],
    ["/de/book/abc%E2%80%9C.", "/de/book/abc"],
    ["/de/book/abc%E2%80%98", "/de/book/abc"],
    ["/de/book/abc%C2%AB", "/de/book/abc"],
    ["/de/book/abc%E2%80%B9", "/de/book/abc"],
    ["/de/book/abc%E2%80%9D", "/de/book/abc"],
    ["/fr/book/abc%C2%BB", "/fr/book/abc"],
    ["/en/book/abc%E2%80%A6", "/en/book/abc"],
    ["/en/book/abc./", "/en/book/abc"],
    ["/en/book/abc%E2%80%94", "/en/book/abc"],
    ["/en/book/abc%E2%80%93", "/en/book/abc"],
    ["/en/book/abc%C2%A0", "/en/book/abc"],
    ["/en/book/abc%E2%80%8B", "/en/book/abc"],
    ["/en/book/abc%60", "/en/book/abc"],
    ["/en/book/abc~", "/en/book/abc"],
  ])("cleans %s", (pathname, expected) => {
    expect(cleanPath(pathname)).toBe(expected);
  });

  it.each([
    "/en/book/abc",
    "/en/book/abc-",
    "/en/book/abc_",
    "/en/book/.",
    "/en/book/a.b",
    "/en/book/abc./x",
    "/en/pricing.",
    "/en/blog/some-post.",
    "/w/f/abc.",
    "/xx/book/abc.",
    "/api/hooks/abc.",
    "/en/book/abc%ZZ.",
  ])("leaves %s alone", (pathname) => {
    expect(cleanPath(pathname)).toBeNull();
  });

  const tokens: [string, () => string][] = [
    ["booking link (base64url)", () => randomBytes(18).toString("base64url")],
    ["booking manage link (base64url)", () => randomBytes(18).toString("base64url")],
    ["invitation (nanoid)", () => nanoid(32)],
    ["form (signed hex)", () => publicFormToken(randomUUID(), SECRET)],
    ["shared page (signed hex)", () => publicLinkToken(randomUUID(), SECRET)],
  ];

  it.each(tokens)("never rewrites a real %s token and always recovers it", (_, generate) => {
    for (let i = 0; i < 500; i += 1) {
      const token = generate();
      for (const route of ["/book/", "/de/book/manage/", "/en/f/", "/p/", "/invitation/"]) {
        expect(cleanPath(`${route}${token}`)).toBeNull();
        expect(cleanPath(`${route}${token}.`)).toBe(`${route}${token}`);
      }
    }
  });
});
