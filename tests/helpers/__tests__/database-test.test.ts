import { afterEach, describe, expect, it, vi } from "vitest";

const REFUSED = "DATABASE_URL must point to a local PostgreSQL instance when RUN_DATABASE_TESTS=true";

function loadHelperWith(environment: { RUN_DATABASE_TESTS: string; DATABASE_URL: string }) {
  for (const [name, value] of Object.entries(environment)) vi.stubEnv(name, value);
  vi.resetModules();
  return import("@/tests/helpers/database-test");
}

describe("database test helper", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["another host", "postgresql://user:secret@db.example.com:5432/app"],
    ["a local host with another host as parameter", "postgresql://user:secret@127.0.0.1:5432/app?host=db.example.com"],
    ["a socket folder as parameter", "postgresql://user:secret@localhost:5432/app?host=/var/run/postgresql"],
    ["another protocol", "mysql://user:secret@127.0.0.1:3306/app"],
  ])("stops the test file before its first test with %s", async (_, DATABASE_URL) => {
    await expect(loadHelperWith({ RUN_DATABASE_TESTS: "true", DATABASE_URL })).rejects.toThrow(REFUSED);
  });

  it("stops the test file without an address", async () => {
    await expect(loadHelperWith({ RUN_DATABASE_TESTS: "true", DATABASE_URL: "" })).rejects.toThrow(
      "DATABASE_URL is required when RUN_DATABASE_TESTS=true",
    );
  });

  it.each(["localhost", "127.0.0.1", "[::1]"])("runs the tests against %s", async (host) => {
    const DATABASE_URL = `postgresql://user:secret@${host}:5432/app`;
    const helper = await loadHelperWith({ RUN_DATABASE_TESTS: "true", DATABASE_URL });

    expect(helper.getLocalDatabaseTestUrl()).toBe(DATABASE_URL);
    expect(helper.describeDatabase).toBe(describe);
  });

  it("skips the tests when they are not asked for", async () => {
    const helper = await loadHelperWith({
      RUN_DATABASE_TESTS: "",
      DATABASE_URL: "postgresql://user:secret@db.example.com:5432/app",
    });

    expect(helper.getLocalDatabaseTestUrl()).toBeNull();
    expect(helper.describeDatabase).not.toBe(describe);
  });
});
