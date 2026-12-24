import { describe, expect, it } from "vitest";

import { isBusyDatabaseError, isTransactionEndedError, prismaClientError } from "../prisma-client-error";

const refusedByDatabase = (code: string, originalCode: string) =>
  Object.assign(new Error("The database refused the query"), {
    code,
    meta: { driverAdapterError: Object.assign(new Error("DriverAdapterError"), { cause: { originalCode } }) },
  });

describe("prismaClientError", () => {
  it.each([
    ["no free connection in the pool", { code: "P2024" }],
    ["no free connection in the database", refusedByDatabase("P2037", "53300")],
    ["a lock that was not free in time", refusedByDatabase("P2010", "55P03")],
  ])("answers %s with the request to try again", (_reason, error) => {
    expect(isBusyDatabaseError(error)).toBe(true);
    expect(prismaClientError(error)).toMatchObject({ status: 429, kind: "rate_limit" });
  });

  it("does not take a transaction that ended or a wrong value for a busy database", () => {
    const ended = { code: "P2028" };
    const taken = refusedByDatabase("P2002", "23505");

    expect(isTransactionEndedError(ended)).toBe(true);
    expect(isBusyDatabaseError(ended)).toBe(false);
    expect(isBusyDatabaseError(taken)).toBe(false);
    expect(prismaClientError(taken)).toMatchObject({ status: 409, kind: "conflict" });
  });

  it("has no answer for an error that does not come from the database", () => {
    expect(prismaClientError(new Error("something else"))).toBeNull();
    expect(prismaClientError(undefined)).toBeNull();
  });
});
