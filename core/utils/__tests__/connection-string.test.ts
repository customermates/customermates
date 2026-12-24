import { describe, expect, it } from "vitest";

import { withExplicitSslMode } from "../connection-string";

describe("withExplicitSslMode", () => {
  it.each(["prefer", "require", "verify-ca"])("turns sslmode=%s into verify-full", (mode) => {
    const result = withExplicitSslMode(
      `postgresql://user:secret@db.example.com/app?sslmode=${mode}&channel_binding=require`,
    );
    expect(new URL(result).searchParams.get("sslmode")).toBe("verify-full");
    expect(new URL(result).searchParams.get("channel_binding")).toBe("require");
    expect(new URL(result).password).toBe("secret");
  });

  it("leaves the rest of the address as it is written, above all the password", () => {
    const address = (mode: string) =>
      `postgresql://user:p%z^&sslmode=x@db.example.com/app?application_name=a%20b&sslmode=${mode}&connect_timeout=5`;

    expect(withExplicitSslMode(address("require"))).toBe(address("verify-full"));
  });

  it("leaves a URL without sslmode, with sslmode=disable or with verify-full unchanged", () => {
    for (const url of [
      "postgresql://verify:verify@127.0.0.1:5432/verify",
      "postgresql://verify:verify@127.0.0.1:5432/verify?sslmode=disable",
      "postgresql://user:secret@db.example.com/app?sslmode=verify-full",
    ])
      expect(withExplicitSslMode(url)).toBe(url);
  });

  it("leaves a URL unchanged that asks for the modes of libpq, where require does not check the certificate", () => {
    const url = "postgresql://user:secret@db.example.com/app?uselibpqcompat=true&sslmode=require";
    expect(withExplicitSslMode(url)).toBe(url);
  });

  it("returns text that is no URL unchanged", () => {
    expect(withExplicitSslMode("not a url")).toBe("not a url");
  });
});
