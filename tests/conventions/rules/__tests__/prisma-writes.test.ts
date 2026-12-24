import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { foreignWriteFindings, modelOwnerFindings, prismaModels, prismaWrites } from "../prisma-writes";

const MODELS = ["Order", "PaymentEvent"];

const writesIn = (text: string, file = "fixture.ts") =>
  prismaWrites(file, MODELS, text).map(({ model, line, operation }) => `${line} ${operation} ${model}`);

describe("the models of a schema", () => {
  it("are the names behind model, not the ones in a comment or an enum", () => {
    const schema = "model Order {\n  id String @id\n}\n\n// model Old {\nenum Kind {\n}\n\nmodel PaymentEvent {\n}\n";
    expect(prismaModels(schema)).toEqual(MODELS);
  });
});

describe("writes to the database", () => {
  it("finds a write on the client, on a transaction and behind a function", () => {
    expect(
      writesIn(
        [
          "await prisma.order.create({ data });",
          "await this.database.paymentEvent.updateMany({ where, data });",
          "await currentDatabase().order.deleteMany({ where });",
        ].join("\n"),
      ),
    ).toEqual(["1 create Order", "2 updateMany PaymentEvent", "3 deleteMany Order"]);
  });

  it("leaves reads and other objects with the same words alone", () => {
    expect(
      writesIn(
        [
          "await prisma.order.findMany({ where });",
          "await prisma.invoice.create({ data });",
          "order.update(data);",
          "cache.order.get(id);",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("finds a write in SQL, wherever the statement stands", () => {
    expect(
      writesIn(
        [
          'const add = Prisma.sql`INSERT INTO "Order" (id) VALUES (${id})`;',
          "await client.query('UPDATE \"PaymentEvent\" SET state = $1', [state]);",
          'await prisma.$executeRaw`WITH old AS (SELECT 1) DELETE  FROM "Order" WHERE id = ${id}`;',
          'await prisma.$queryRaw`SELECT ${id} FROM "Order"; UPDATE "Order" SET id = ${id}`;',
        ].join("\n"),
        "fixture.mjs",
      ),
    ).toEqual(["1 INSERT INTO Order", "2 UPDATE PaymentEvent", "3 DELETE FROM Order", "4 UPDATE Order"]);
  });

  it("does not take a locking read or a table of somebody else for a write", () => {
    expect(
      writesIn('await prisma.$queryRaw`SELECT id FROM "Order" FOR UPDATE`;\nconst other = \'DELETE FROM "Session"\';'),
    ).toEqual([]);
  });
});

describe("the owners of the models", () => {
  it("wants an owner for every model and no owner for a model that is gone", () => {
    expect(problemsOf(modelOwnerFindings(MODELS, { Order: "orders.ts", Invoice: "invoices.ts" }))).toEqual([
      "PaymentEvent has no owner, name the one file that writes it",
      "Invoice has an owner and is no model any more",
    ]);
  });

  it("lets only the named files write a model", () => {
    const writes = ["orders.ts", "scripts/repair-orders.ts", "elsewhere.ts"].flatMap((file) =>
      prismaWrites(file, MODELS, "prisma.order.update({ where, data });"),
    );
    expect(problemsOf(foreignWriteFindings(writes, { Order: ["orders.ts", "scripts/repair-orders.ts"] }))).toEqual([
      "elsewhere.ts:1 update on Order, written only by orders.ts, scripts/repair-orders.ts",
    ]);
  });

  it("knows a model that nobody writes any more", () => {
    const writes = prismaWrites("orders.ts", MODELS, "prisma.order.create({ data });");
    expect(modelOwnerFindings(["Order"], { Order: [] })).toEqual([]);
    expect(problemsOf(foreignWriteFindings(writes, { Order: [] }))).toEqual([
      "orders.ts:1 create on Order, written only by nobody",
    ]);
  });
});
