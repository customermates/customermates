import { describe, expect, it, vi } from "vitest";

const createClient = vi.hoisted(() => vi.fn());

vi.mock("@/env", () => ({
  env: { DATABASE_URL: "postgresql://test:test@localhost:5432/test", NODE_ENV: "production" },
}));
vi.mock("@/generated/prisma", () => ({
  PrismaClient: class {
    $extends = () => ({});
    constructor(options: unknown) {
      createClient(options);
    }
  },
}));

await import("../db");

describe("database client", () => {
  it("lets a transaction wait up to twenty seconds for a free connection", () => {
    expect(createClient.mock.calls).toEqual([[expect.objectContaining({ transactionOptions: { maxWait: 20_000 } })]]);
  });
});
