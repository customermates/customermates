import { afterEach, describe, expect, it, vi } from "vitest";

async function configuredMailKey(value: string | undefined): Promise<string | undefined> {
  vi.resetModules();
  vi.stubEnv("RESEND_API_KEY", value);
  const { env } = await import("@/env");
  return env.RESEND_API_KEY;
}

describe("mail key", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(["XXX", "xxx", " XXX "])(
    "counts the placeholder %j of an older self-hosted template as no key",
    async (value) => {
      expect(await configuredMailKey(value)).toBeUndefined();
    },
  );

  it.each([undefined, "", "  "])("counts %j as no key", async (value) => {
    expect(await configuredMailKey(value)).toBeUndefined();
  });

  it("hands on a key", async () => {
    expect(await configuredMailKey("re_synthetic_xxx")).toBe("re_synthetic_xxx");
  });
});
