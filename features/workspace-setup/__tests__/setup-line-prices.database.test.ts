import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { LinePriceWorkspace } from "./line-price-workspace";

import { randomUUID } from "node:crypto";
import { omit } from "lodash";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { describeDatabase } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

const {
  getDeleteTrashPermanentlyInteractor,
  getPreviewTrashDeletionInteractor,
  getQueryTrashInteractor,
  getRestoreTrashInteractor,
} = await import("@/core/di");
const { prisma } = await import("@/prisma/db");
const { createLinePriceWorkspace } = await import("./line-price-workspace");

const UNIT_PRICE = "lineItem.effectivePrice";
const MANY = 501;

function liveUnitPrice(change: ConfigurationChange): ConfigurationChange {
  return {
    ...change,
    operations: change.operations.map((operation) =>
      operation.operation === "putField" &&
      operation.field.id === `$field.${UNIT_PRICE}` &&
      operation.field.behavior.kind === "snapshot"
        ? {
            ...operation,
            field: {
              ...operation.field,
              behavior: { kind: "formula", expression: operation.field.behavior.expression },
            },
          }
        : operation,
    ),
  };
}

async function addLines(w: LinePriceWorkspace, deal: RecordRef, offering: RecordRef, price: number, count: number) {
  const { revision } = await w.model();
  const value = (amount: number) => ({ state: "value" as const, value: w.euro(String(amount)) });
  const refs = Array.from({ length: count }, () => ({ typeId: w.id("$list.lineItem"), recordId: randomUUID() }));
  await w.transaction(async () => {
    for (const ref of refs) {
      await w.repo.create(ref, []);
      await w.repo.setValue(
        ref,
        w.nameField("lineItem"),
        { state: "value", value: { kind: "text", value: "Seeded line" } },
        revision,
      );
      await w.repo.setValue(ref, w.id("$field.lineItem.quantity"), { state: "value", value: w.number("1") }, revision);
      await w.repo.setValue(ref, w.id(`$field.${UNIT_PRICE}`), value(price), revision);
      await w.repo.setValue(ref, w.id("$field.lineItem.amount"), value(price), revision);
      await w.repo.link(w.id("$rel.lineItemDeal"), ref, deal);
      await w.repo.link(w.id("$rel.lineItemOffering"), ref, offering);
    }
    await w.repo.setValue(deal, w.id("$field.deal.value"), value(price * count), revision);
  });
  await w.run(() => prisma.$executeRaw`ANALYZE "CrmRecord", "RecordValue", "RecordValueDependency", "RecordLink"`);
  return refs;
}

describeDatabase("unit price of the line items a guided setup creates", { timeout: 120_000 }, () => {
  let w: LinePriceWorkspace;
  beforeAll(async () => {
    w = await createLinePriceWorkspace();
  }, 120_000);
  afterAll(async () => {
    await w?.cleanup();
  });

  it("saves the price of the offering with the line and keeps it when the offering changes", async () => {
    const offering = await w.offering("100");
    const won = await w.create("deal");
    const line = await w.line(won, [], offering);
    expect([await w.unitPrice(line), await w.dealValue(won)]).toEqual([100, 200]);

    await w.reprice(offering, "120");
    expect([await w.unitPrice(line), await w.dealValue(won)]).toEqual([100, 200]);

    const next = await w.create("deal");
    expect(await w.unitPrice(await w.line(next, [], offering))).toBe(120);
    expect([await w.dealValue(next), await w.dealValue(won)]).toEqual([240, 200]);
  });

  it("saves the price when the offering is chosen after the line was made", async () => {
    const offering = await w.offering("100");
    const deal = await w.create("deal");
    const line = await w.line(deal);
    expect(await w.unitPrice(line)).toBe("missing");

    await w.update(line, [], w.swap(null, offering));
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([100, 200]);
    await w.reprice(offering, "120");
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([100, 200]);
  });

  it("lets a price sent with the offering win", async () => {
    const offering = await w.offering("100");
    const deal = await w.create("deal");
    const made = await w.line(deal, [[UNIT_PRICE, w.euro("80")]], offering);
    expect(await w.unitPrice(made)).toBe(80);

    const chosen = await w.line(deal);
    await w.update(chosen, [[UNIT_PRICE, w.euro("70")]], w.swap(null, offering));
    expect(await w.unitPrice(chosen)).toBe(70);

    const cleared = await w.line(deal);
    await w.update(cleared, [[UNIT_PRICE, null]], w.swap(null, offering));
    expect(await w.unitPrice(cleared)).toBe("missing");
  });

  it("keeps a typed price through every change except another offering", async () => {
    const offering = await w.offering("100");
    const other = await w.offering("500");
    const deal = await w.create("deal");
    const line = await w.line(deal, [], offering);
    await w.update(line, [[UNIT_PRICE, w.euro("90")]]);
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([90, 180]);

    await w.update(line, [["lineItem.quantity", w.number("3")]]);
    const stage = (await w.model()).fields.find((field) => field.id === w.id("$field.deal.stage"));
    const won = stage?.options.find((option) => option.label === "Won");
    if (!won) throw new Error("The setup made no won stage");
    await w.update(deal, [["deal.stage", { kind: "select", value: won.id }]]);
    await w.reprice(offering, "120");
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([90, 270]);

    await w.update(line, [], { linkChanges: [{ action: "link", ...w.offeringLink(offering) }] });
    expect(await w.unitPrice(line)).toBe(90);

    await w.update(line, [], w.swap(offering, other));
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([500, 1500]);
  });

  it("keeps the price when the offering is taken off the line or sent again", async () => {
    const offering = await w.offering("100");
    const deal = await w.create("deal");
    const line = await w.line(deal, [], offering);
    await w.reprice(offering, "120");

    await w.update(line, [], w.swap(offering, offering));
    expect(await w.unitPrice(line)).toBe(100);
    const other = await w.offering("500");
    const undone = [
      [w.change("link", other), w.change("unlink", other)],
      [w.change("unlink", offering), w.change("link", other), w.change("unlink", other), w.change("link", offering)],
    ];
    await w.update(line, [], { linkChanges: undone[1] });
    expect(await w.unitPrice(line)).toBe(100);
    await w.update(line, [], { linkChanges: [w.change("unlink", offering)] });
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([100, 200]);
    await w.update(line, [], { linkChanges: undone[0] });
    expect(await w.unitPrice(line)).toBe(100);
  });

  it("saves the price for a link made from the offering, alone or for several lines at once", async () => {
    const offering = await w.offering("100");
    const deal = await w.create("deal");
    const relationId = w.id("$rel.lineItemOffering");
    const fromOffering = await w.line(deal);
    await w.update(offering, [], {
      linkChanges: [{ action: "link", relationId, direction: "incoming", record: fromOffering }],
    });
    expect(await w.unitPrice(fromOffering)).toBe(100);

    const direct = await w.line(deal);
    await w.send({ action: "link", relationId, source: direct, target: offering });
    expect(await w.unitPrice(direct)).toBe(100);

    const several = [await w.line(deal), await w.line(deal)];
    const targets = await Promise.all(
      several.map(async (ref) => ({ ref, expectedVersion: (await w.stored(ref)).version })),
    );
    await w.send({ action: "updateMany", targets, fields: [], ...w.swap(null, offering) });
    expect([await w.unitPrice(several[0]), await w.unitPrice(several[1])]).toEqual([100, 100]);
    expect(await w.dealValue(deal)).toBe(800);
  });

  it("leaves the unit price empty for an offering without a price", async () => {
    const offering = await w.offering(null);
    const deal = await w.create("deal");
    const line = await w.line(deal, [], offering);
    expect(await w.amount(offering, "service.price")).toBe("missing");
    expect([await w.unitPrice(line), await w.amount(line, "lineItem.amount")]).toEqual(["missing", "missing"]);

    const priced = await w.offering("100");
    const swapped = await w.line(deal, [], priced);
    expect(await w.unitPrice(swapped)).toBe(100);
    await w.update(swapped, [], w.swap(priced, offering));
    expect(await w.unitPrice(swapped)).toBe("missing");
  });

  it("saves the price in the currency of the offering and adds up only one currency", async () => {
    const dollars = (value: string) => ({ kind: "decimal" as const, value, currency: "USD" });
    const offering = await w.create("service", [["service.price", dollars("100")]]);
    const deal = await w.create("deal");
    const line = await w.line(deal, [], offering);
    expect(await w.result(line, UNIT_PRICE)).toEqual({ state: "value", value: dollars("100") });
    expect(await w.result(deal, "deal.value")).toEqual({ state: "value", value: dollars("200") });

    await w.line(deal, [], await w.offering("100"));
    expect(await w.result(deal, "deal.value")).toEqual({ state: "error", code: "currency_mismatch" });
  });

  it("keeps the line and its price when the offering is deleted, restored and deleted for good", async () => {
    await w.grantMember("deal", ["readAll"]);
    await w.grantMember("service", ["readOwn"]);
    const [offering, hidden] = [await w.offering("100"), await w.offering("300")];
    await w.update(offering, [], { assignedUserIds: [w.member.id] });
    const deal = await w.create("deal");
    const line = await w.line(deal, [], offering);
    const secret = await w.line(await w.create("deal"), [], hidden);
    expect(await w.memberSees(secret, UNIT_PRICE)).toBe("restricted");
    await w.reprice(offering, "120");
    const kept = async () => {
      expect(await w.memberSees(line, UNIT_PRICE)).toBe(100);
      expect(await w.memberSees(deal, "deal.value")).toBe(200);
      return [await w.exists(line), await w.unitPrice(line), await w.dealValue(deal)];
    };
    expect(await kept()).toEqual([true, 100, 200]);
    const remove = async () => {
      const deleted = await w.send({
        action: "delete",
        ref: offering,
        expectedVersion: (await w.stored(offering)).version,
      });
      if (deleted.status !== "completed" || !deleted.trashBatchId) throw new Error("Not moved to Trash");
      return deleted.trashBatchId;
    };

    const batchId = await remove();
    expect(await kept()).toEqual([true, 100, 200]);
    const restored = await w.run(() => getRestoreTrashInteractor().invoke({ batchId } as never));
    expect(restored).toMatchObject({ ok: true });
    expect(await w.exists(offering)).toBe(true);
    expect(await kept()).toEqual([true, 100, 200]);

    await remove();
    const listed = await w.run(() => getQueryTrashInteractor().invoke({} as never));
    if (!listed.ok) throw new Error("Trash could not be read");
    expect(listed.data.items).toHaveLength(1);
    const itemIds = listed.data.items.map((item) => item.id);
    const impact = await w.run(() => getPreviewTrashDeletionInteractor().invoke({ itemIds }));
    if (!impact.ok) throw new Error(JSON.stringify(impact.error));
    const purged = await w.run(() =>
      getDeleteTrashPermanentlyInteractor().invoke({ itemIds, expectedImpactHash: impact.data.impactHash }),
    );
    expect(purged).toMatchObject({ ok: true, data: { deletedItemIds: itemIds } });
    expect(await kept()).toEqual([true, 100, 200]);
  });

  it("refuses the mode for a calculation that reads no linked record and still accepts the earlier modes", async () => {
    const field = (label: string, capture: string, own: boolean) => ({
      operation: "putField" as const,
      field: {
        id: randomUUID(),
        typeId: w.id("$list.lineItem"),
        label,
        valueType: own ? ("number" as const) : ("currency" as const),
        behavior: {
          kind: "snapshot" as const,
          capture: capture as "create",
          expression: own
            ? { kind: "field" as const, fieldId: w.id("$field.lineItem.quantity") }
            : {
                kind: "related" as const,
                relationId: w.id("$rel.lineItemOffering"),
                direction: "outgoing" as const,
                reducer: "one" as const,
                expression: { kind: "field" as const, fieldId: w.id("$field.service.price") },
              },
        },
        required: false,
        position: 20,
        format: own ? {} : { currency: "EUR" },
        options: [],
      },
    });
    const refused = field("Own", "whenLinked", true);
    expect(await w.issues([refused])).toEqual([{ code: "snapshot_reads_no_link", fieldId: refused.field.id }]);
    await expect(w.configure([refused])).rejects.toThrow("recordConfigurationInvalid");
    const onChange = field("On change", "whenChanged", false);
    await w.configure([
      field("On creation", "create", false),
      field("On request", "explicit", true),
      {
        ...onChange,
        field: {
          ...onChange.field,
          behavior: {
            ...onChange.field.behavior,
            triggerFieldId: w.id("$field.lineItem.quantity"),
            triggerValue: w.number("5"),
          },
        },
      },
    ]);
    const line = await w.line(await w.create("deal"), [], await w.offering("100"));
    expect(await w.unitPrice(line)).toBe(100);
  });
});

describeDatabase("unit prices beyond the synchronous limit", { timeout: 300_000 }, () => {
  const workspaces: LinePriceWorkspace[] = [];
  const workspace = async (...args: Parameters<typeof createLinePriceWorkspace>) => {
    const created = await createLinePriceWorkspace(...args);
    workspaces.push(created);
    return created;
  };
  afterAll(async () => {
    for (const w of workspaces) await w.cleanup();
  }, 120_000);

  it("saves, keeps and replaces prices in a write that runs in the background", async () => {
    const w = await workspace();
    const [offering, deal, next] = [await w.offering("100"), await w.create("deal"), await w.create("deal")];
    const [line] = await addLines(w, deal, offering, 100, MANY);
    const [empty, typed] = [await w.line(next), await w.line(next, [[UNIT_PRICE, w.euro("90")]])];
    const listPrice = randomUUID();
    const relationId = w.id("$rel.lineItemOffering");
    await w.configure([
      {
        operation: "putField",
        field: {
          id: listPrice,
          label: "List price today",
          typeId: w.id("$list.lineItem"),
          valueType: "currency",
          behavior: {
            kind: "lookup",
            expression: {
              kind: "related",
              relationId,
              direction: "outgoing",
              reducer: "one",
              expression: { kind: "field", fieldId: w.id("$field.service.price") },
            },
          },
          required: false,
          position: 20,
          format: { currency: "EUR" },
          options: [],
        },
      },
    ]);
    const before = w.stagedWrites();
    await w.update(offering, [["service.price", w.euro("120")]], {
      linkChanges: [empty, typed].map((record) => ({ action: "link", relationId, direction: "incoming", record })),
    });
    expect(w.stagedWrites()).toBe(before + 1);
    const today = (await w.stored(line)).values.find((value) => value.fieldId === listPrice);
    expect([Number(today?.decimalValue), await w.unitPrice(line)]).toEqual([120, 100]);
    expect([await w.unitPrice(empty), await w.unitPrice(typed)]).toEqual([120, 120]);
    expect([await w.dealValue(deal), await w.dealValue(next)]).toEqual([MANY * 100, 480]);

    const other = await w.offering("500");
    const incoming = (action: "link" | "unlink") => ({ action, relationId, direction: "incoming" as const });
    await w.update(empty, [], { linkChanges: [w.change("unlink", offering)] });
    await w.update(typed, [], { linkChanges: [w.change("unlink", offering)] });
    await w.update(offering, [["service.price", w.euro("130")]], {
      linkChanges: [{ ...incoming("unlink"), record: line }],
    });
    await w.update(other, [], { linkChanges: [{ ...incoming("link"), record: line }] });
    expect([await w.unitPrice(line), await w.unitPrice(empty)]).toEqual([500, 120]);
    expect(await w.dealValue(deal)).toBe((MANY - 1) * 100 + 500);
    const staged = w.stagedWrites();
    await w.send({ action: "delete", ref: offering, expectedVersion: (await w.stored(offering)).version });
    expect(w.stagedWrites()).toBe(staged + 1);
    expect(await w.exists(line)).toBe(true);
    expect(await w.dealValue(deal)).toBe((MANY - 1) * 100 + 500);
  });

  it("keeps the prices of a workspace whose live unit price is switched to the saved one", async () => {
    const w = await workspace(liveUnitPrice);
    const [offering, deal] = [await w.offering("100"), await w.create("deal")];
    const [line] = await addLines(w, deal, offering, 100, MANY);
    const field = (await w.model()).fields.find((candidate) => candidate.id === w.id(`$field.${UNIT_PRICE}`));
    if (field?.behavior.kind !== "formula") throw new Error("Expected the live unit price");
    await w.configure([
      {
        operation: "putField",
        field: {
          ...omit(field, ["archived", "publishedSummary"]),
          behavior: {
            kind: "snapshot",
            expression: field.behavior.expression,
            capture: "whenLinked",
            allowManualOverride: true,
          },
        },
      },
    ]);
    expect(w.stagedWrites()).toBe(1);
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([100, MANY * 100]);
    await w.reprice(offering, "120");
    expect([await w.unitPrice(line), await w.dealValue(deal)]).toEqual([100, MANY * 100]);
    expect(await w.unitPrice(await w.line(deal, [], offering))).toBe(120);
  });
});
