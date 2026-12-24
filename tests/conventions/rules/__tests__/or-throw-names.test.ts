import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { orThrowNameFindings } from "../or-throw-names";

const found = (...members: string[]) =>
  problemsOf(orThrowNameFindings("orders.ts", ["class Orders {", ...members, "}"].join("\n")));

describe("the names of repository methods that throw", () => {
  it("asks for OrThrow when a missing row throws", () => {
    expect(
      found(
        "find(id: string) { return this.db.order.findUniqueOrThrow({ where: { id } }); }",
        "async load(id: string) { const row = await this.find(id); if (!row) throw new Error(`Order ${id} not found`); return row; }",
        "async open(id: string) { throw new NotFoundError(id); }",
        "first() { return retry(this.db.order.findFirstOrThrow, {}); }",
        'one() { return this.db.order["findUniqueOrThrow"]({}); }',
      ),
    ).toEqual([
      "orders.ts:2 find throws on a missing row, name it *OrThrow",
      "orders.ts:3 load throws on a missing row, name it *OrThrow",
      "orders.ts:4 open throws on a missing row, name it *OrThrow",
      "orders.ts:5 first throws on a missing row, name it *OrThrow",
      "orders.ts:6 one throws on a missing row, name it *OrThrow",
    ]);
  });

  it("accepts OrThrow at the end or before another word of the name", () => {
    expect(
      found(
        "findOrThrow(id: string) { return this.db.order.findFirstOrThrow({ where: { id } }); }",
        'findOrThrowUnscoped(id: string) { throw new Error("Order not found"); }',
      ),
    ).toEqual([]);
  });

  it("does not ask a private method, one that throws for another reason or one that returns a failure", () => {
    expect(
      found(
        "private one(id: string) { return this.db.order.findUniqueOrThrow({ where: { id } }); }",
        'cancel(state: string) { if (state === "paid") throw new Error("A paid order stays"); }',
        "bind(count: number) { if (count === 0) throw unwindFailure(CustomErrorCode.orderNotFound); }",
      ),
    ).toEqual([]);
  });

  it("finds a name that promises to throw and does not", () => {
    expect(
      found(
        "findOrThrow(id: string) { return this.db.order.findUnique({ where: { id } }); }",
        "renameAllOrThrow(name: string) { return this.db.order.updateMany({ data: { name } }); }",
      ),
    ).toEqual([
      "orders.ts:2 findOrThrow never throws, leave OrThrow out of its name",
      "orders.ts:3 renameAllOrThrow never throws, leave OrThrow out of its name",
    ]);
  });

  it("knows that writing one row and everything else of that name throw too", () => {
    expect(
      found(
        "renameOrThrow(id: string, name: string) { return this.db.order.update({ where: { id }, data: { name } }); }",
        "loadOrThrow(id: string) { return this.rows.findOrThrow(id); }",
        "readOrThrow(id: string) { return rowOrThrow(this.rows, id); }",
      ),
    ).toEqual([]);
  });
});
