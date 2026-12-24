import type { MutateRecordInput } from "@/features/records/record-query.schema";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { LinePriceWorkspace } from "./line-price-workspace";

import { randomUUID } from "node:crypto";
import { createTranslator } from "next-intl";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import messages from "@/i18n/locales/en.json";
import { describeDatabase } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    BETTER_AUTH_SECRET: "line-price-surfaces-secret",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(createTranslator({ locale: "en", messages })),
}));

const { getSubmitPublicFormInteractor, getUpsertPublicFormInteractor } = await import("@/core/di");
const { importRecordsAction, mutateRecordAction } = await import(
  "@/app/[locale]/(protected)/w/[workspace]/records/actions"
);
const { getAgentAiTools } = await import("@/ee/agent-chat/agent-tools");
const { executeMcpTool } = await import("@/features/mcp-tools/mcp-tool");
const { mutateRecordTool } = await import("@/features/mcp-tools/record-model.mcp-tools");
const { renderToken } = await import("@/core/network/public-submit-guard");
const { postAs, restRoute } = await import("@/tests/helpers/rest-route-workspace");
const { createLinePriceWorkspace } = await import("./line-price-workspace");

const UNIT_PRICE = "lineItem.effectivePrice";

type Surface = (w: LinePriceWorkspace, input: MutateRecordInput) => Promise<unknown>;

const app: Surface = async (w, input) => {
  const result = await w.run(() => mutateRecordAction(input));
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, data: { status: "completed" } });
};
const rest: Surface = async (w, input) => {
  const response = await postAs(w, w.admin, await restRoute("/v1/records/mutate"), input);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
};
const mcp: Surface = async (w, input) => {
  const result = await w.run(() => executeMcpTool(mutateRecordTool, [input]));
  expect(result.ok, result.result).toBe(true);
};
const mate: Surface = async (w, input) => {
  const tools = getAgentAiTools({
    runInCallerContext: (run) => w.run(run),
    runExactlyOnce: (_call, _tool, run) => run(),
    requestApproval: () => Promise.resolve("approve"),
    resolveApprovalContext: (_tool, value) => Promise.resolve({ ok: true, input: value }),
    runUiCommand: () => Promise.resolve({ ok: false, result: "not used" }),
    createSupportTicket: () => Promise.resolve({ ok: true, result: "not used" }),
    resultMaxChars: 6000,
  });
  const execute = tools.mutate_crm_record.execute;
  if (typeof execute !== "function") throw new Error("Mate cannot change records");
  const result = await execute(input, { toolCallId: randomUUID(), messages: [], context: undefined });
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
};

describeDatabase("unit price of a line item, by the way it is written", { timeout: 120_000 }, () => {
  let w: LinePriceWorkspace;
  beforeAll(async () => {
    w = await createLinePriceWorkspace();
  }, 120_000);
  afterAll(async () => {
    await w?.cleanup();
  });

  it.each([
    ["the app", app],
    ["REST", rest],
    ["MCP", mcp],
    ["Mate", mate],
  ])("%s saves the price, keeps it and lets a sent price win", async (_name, write) => {
    const send = async (mutation: MutateRecordInput["mutation"]) => write(w, await w.request(mutation));
    const [offering, other] = [await w.offering("100"), await w.offering("500")];
    const deal = await w.create("deal");
    const withOffering = await w.created("lineItem", () =>
      send(
        w.creation("lineItem", [["lineItem.quantity", w.number("2")]], [w.dealLink(deal), w.offeringLink(offering)]),
      ),
    );
    const nameFirst = await w.created("lineItem", () =>
      send(w.creation("lineItem", [["lineItem.quantity", w.number("2")]], [w.dealLink(deal)])),
    );
    expect([await w.unitPrice(withOffering), await w.unitPrice(nameFirst)]).toEqual([100, "missing"]);
    await send(await w.changeOf(nameFirst, [], w.swap(null, offering)));
    await send(await w.changeOf(offering, [["service.price", w.euro("120")]]));
    expect([await w.unitPrice(withOffering), await w.unitPrice(nameFirst)]).toEqual([100, 100]);
    expect(await w.dealValue(deal)).toBe(400);

    await send(await w.changeOf(withOffering, [[UNIT_PRICE, w.euro("90")]]));
    await send(await w.changeOf(withOffering, [], w.swap(offering, other)));
    await send(await w.changeOf(nameFirst, [[UNIT_PRICE, w.euro("70")]], w.swap(offering, other)));
    expect([await w.unitPrice(withOffering), await w.unitPrice(nameFirst)]).toEqual([500, 70]);
    expect(await w.dealValue(deal)).toBe(1140);
  });

  it("an import saves the price of the offering unless the row brings its own", async () => {
    const offering = await w.offering("100");
    const dealType = w.id("$list.deal");
    const lineType = w.id("$list.lineItem");
    const deal: RecordRef = { typeId: dealType, recordId: randomUUID() };
    const line = (): RecordRef => ({ typeId: lineType, recordId: randomUUID() });
    const [plain, empty, priced] = [line(), line(), line()];
    const text = (value: string) => ({ state: "value" as const, value: { kind: "text" as const, value } });
    const price = w.id(`$field.${UNIT_PRICE}`);
    const lineFields = [
      { fieldId: w.nameField("lineItem"), result: text("Imported line") },
      { fieldId: w.id("$field.lineItem.quantity"), result: { state: "value" as const, value: w.number("2") } },
    ];
    const imported = async (mode: "create" | "update", document: Record<string, unknown>) => {
      const { revision } = await w.model();
      const result = await w.run(() =>
        importRecordsAction({
          mode,
          idempotencyKey: randomUUID(),
          document: {
            format: "customermates-records",
            version: 1,
            typeId: dealType,
            schemaRevision: revision,
            ...document,
          },
        } as never),
      );
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    };
    const toDeal = (source: RecordRef) => ({ relationId: w.id("$rel.lineItemDeal"), source, target: deal });
    const toOffering = (source: RecordRef, target = offering) => ({
      relationId: w.id("$rel.lineItemOffering"),
      source,
      target,
    });
    const own = (value: string) => ({ fieldId: price, result: { state: "value", value: w.euro(value) } });
    const dealRow = { ref: deal, fields: [{ fieldId: w.nameField("deal"), result: text("Imported deal") }] };
    const lines = [plain, empty, priced];
    await imported("create", {
      records: [
        dealRow,
        { ref: plain, fields: lineFields },
        { ref: empty, fields: [...lineFields, { fieldId: price, result: { state: "missing" } }] },
        { ref: priced, fields: [...lineFields, own("80")] },
      ],
      links: [...lines.map(toDeal), ...lines.map((ref) => toOffering(ref))],
    });
    await w.reprice(offering, "120");
    expect(await Promise.all(lines.map((ref) => w.unitPrice(ref)))).toEqual([100, "missing", 80]);
    expect(await w.dealValue(deal)).toBe(360);

    const other = await w.offering("500");
    const swapped = [plain, priced];
    for (const ref of swapped) await w.update(ref, [], { linkChanges: [w.change("unlink", offering)] });
    await imported("update", {
      records: [dealRow, { ref: plain, fields: lineFields }, { ref: priced, fields: [...lineFields, own("85")] }],
      links: [...swapped.map(toDeal), ...swapped.map((ref) => toOffering(ref, other))],
    });
    expect(await Promise.all(lines.map((ref) => w.unitPrice(ref)))).toEqual([500, "missing", 85]);

    const unreadable = { fieldId: price, result: { state: "restricted" } };
    await w.update(priced, [], { linkChanges: [w.change("unlink", other)] });
    await imported("update", {
      records: [
        dealRow,
        { ref: plain, fields: [...lineFields, unreadable] },
        { ref: priced, fields: [...lineFields, unreadable] },
      ],
      links: [...swapped.map(toDeal), toOffering(priced, other)],
      unlinks: [toOffering(priced, other)],
    });
    expect(await Promise.all(lines.map((ref) => w.unitPrice(ref)))).toEqual([500, "missing", 85]);
  });

  it("a public form saves a value that is taken when its link is made", async () => {
    const taken = randomUUID();
    await w.configure([
      {
        operation: "putField",
        field: {
          id: taken,
          typeId: w.id("$list.deal"),
          label: "Contacts at the start",
          valueType: "number",
          behavior: {
            kind: "snapshot",
            capture: "whenLinked",
            expression: {
              kind: "related",
              relationId: w.id("$rel.dealContacts"),
              direction: "outgoing",
              reducer: "count",
              expression: { kind: "literal", value: null },
            },
          },
          required: false,
          position: 30,
          options: [],
        },
      },
    ]);
    const saved = await w.run(() =>
      getUpsertPublicFormInteractor().invoke({
        typeId: w.id("$list.deal"),
        name: "Website",
        config: {
          title: "Ask for an offer",
          description: null,
          submitLabel: "Send",
          fields: [{ fieldId: w.nameField("deal"), label: "Subject", helpText: null, required: true }],
          person: {
            typeId: w.id("$list.contact"),
            relationshipId: w.id("$rel.dealContacts"),
            emailLabel: "Email",
            nameLabel: "Name",
            nameFieldId: w.nameField("contact"),
          },
          consent: null,
          success: { message: "Thank you.", redirectUrl: null },
          locale: null,
        },
      }),
    );
    if (!saved.ok) throw new Error(JSON.stringify(saved.error));
    const deal = await w.created("deal", async () => {
      const result = await getSubmitPublicFormInteractor().invoke({
        token: new URL(saved.data.url).pathname.split("/").at(-1) ?? "",
        renderToken: renderToken(saved.data.id, new Date(Date.now() - 10_000), "line-price-surfaces-secret"),
        email: "visitor@example.test",
        name: "Vera Visitor",
        answers: { [w.nameField("deal")]: "New website" },
      });
      expect(result).toMatchObject({ status: "submitted" });
    });
    const field = (await w.stored(deal)).values.find((value) => value.fieldId === taken);
    expect(Number(field?.decimalValue)).toBe(1);
  });
});
