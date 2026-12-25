import { recordItem } from "./record-rows";
import { randomUUID } from "node:crypto";
import type { APIRequestContext, Request } from "@playwright/test";
import { request as playwrightRequest } from "@playwright/test";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { presetId } from "../../features/records/crm-preset";
import { ProviderConfigurationChangeSchema } from "../../features/records/configuration-provider.schema";
import {
  RecordDtoSchema,
  RecordModelSchema,
} from "../../features/records/record-model.schema";
import { RecordOperationResultSchema } from "../../features/records/record-query.schema";
import { RecordMeasureResultSchema } from "../../features/records/record-measure.schema";
import { ConfigurationPreviewSchema } from "../../features/records/configuration.schema";
import { ManageDataViewsResultSchema } from "../../features/data-view/manage-data-views.schema";
import { mintApiKey } from "./api-key";
import { localE2eEnvironment } from "./local-environment";
import { test, expect, collectPageErrors } from "./fixtures";
import { invokesServerAction, serverActionIds } from "./server-actions";
import { e2eAppMode, expectHydrated } from "./workspace-switching";
import { companyPath, companySlug } from "./app-paths";

const DiscoverySchema = z.object({
  schemaRevision: z.number().int(),
  types: z.array(
    z.object({ id: z.uuid(), label: z.string(), pluralLabel: z.string() }),
  ),
});

test("configures a type, formula, saved view and widget over authenticated MCP and opens the persisted result in the UI", async ({
  page,
  database,
  workspace,
  companyId,
  isMobile,
}, testInfo) => {
  const { baseUrl } = localE2eEnvironment();
  const credential = await mintApiKey(database, workspace, "Local record tool verification");
  const client = new Client({
    name: "local-record-verification",
    version: "2.0.0",
  });
  const transport = new StreamableHTTPClientTransport(
    new URL(`${baseUrl}/api/v1/mcp`),
    {
      requestInit: { headers: { "x-api-key": credential.key } },
    },
  );
  const call = async (name: string, arguments_: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: arguments_ });
    expect(result.isError, `${name} returned a tool error`).not.toBe(true);
    expect(
      result.structuredContent,
      `${name} omitted structured content`,
    ).toBeDefined();
    return result.structuredContent;
  };
  const errors = collectPageErrors(page);
  try {
    await client.connect(transport);
    const catalog = await client.listTools();
    expect(catalog.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "discover_record_types",
        "get_record_model",
        "configure_record_model",
        "mutate_crm_record",
        "manage_data_views",
        "manage_widgets",
      ]),
    );
    expect(catalog.tools.map((tool) => tool.name)).not.toContain("create_deal");
    const discovery = DiscoverySchema.parse(
      await call("discover_record_types", {
        includeEmbedded: false,
        page: 1,
        pageSize: 25,
      }),
    );
    const change = ProviderConfigurationChangeSchema.parse({
      expectedRevision: discovery.schemaRevision,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "createType",
          reference: "$projects",
          label: "Project",
          pluralLabel: "Projects",
          description: "Local protocol fixture",
          icon: "folder",
          embedded: false,
          accessPresetId: null,
        },
        {
          operation: "putField",
          field: {
            id: "$budget",
            typeId: "$projects",
            label: "Budget",
            valueType: "number",
            behavior: { kind: "input" },
            required: false,
            archived: false,
            options: [],
            position: 2,
          },
        },
        {
          operation: "putField",
          field: {
            id: "$half",
            typeId: "$projects",
            label: "Half budget",
            valueType: "number",
            behavior: {
              kind: "formula",
              expression: {
                root: "half",
                nodes: [
                  { id: "budget", kind: "field", fieldId: "$budget" },
                  {
                    id: "factor",
                    kind: "literal",
                    value: { kind: "decimal", value: "0.5", currency: null },
                  },
                  {
                    id: "half",
                    kind: "operation",
                    operator: "multiply",
                    argumentNodes: ["budget", "factor"],
                  },
                ],
              },
            },
            required: false,
            archived: false,
            options: [],
            position: 3,
          },
        },
      ],
    });
    const preview = z
      .object({
        action: z.literal("preview"),
        result: ConfigurationPreviewSchema,
      })
      .parse(
        await call("configure_record_model", { action: "preview", change }),
      );
    expect(preview.result.valid).toBe(true);
    const before = await database.query(
      'SELECT COUNT(*)::integer AS count FROM "RecordTypeDefinition" WHERE "companyId"=$1 AND "pluralLabel"=\'Projects\'',
      [companyId],
    );
    expect(before.rows).toEqual([{ count: 0 }]);
    const apply = async () =>
      z
        .object({
          action: z.literal("apply"),
          result: RecordOperationResultSchema,
        })
        .parse(
          await call("configure_record_model", { action: "apply", change }),
        );
    const applied = await apply();
    expect(applied.result.status).toBe("completed");
    expect(await apply()).toEqual(applied);
    const projects = DiscoverySchema.parse(
      await call("discover_record_types", {
        search: "Projects",
        includeEmbedded: false,
        page: 1,
        pageSize: 25,
      }),
    );
    expect(projects.types).toHaveLength(1);
    const typeId = projects.types[0].id;
    const model = RecordModelSchema.parse(
      await call("get_record_model", { typeIds: [typeId] }),
    );
    const type = model.types.find((type) => type.id === typeId)!;
    const budget = model.fields.find(
      (field) => field.typeId === typeId && field.label === "Budget",
    )!;
    const half = model.fields.find(
      (field) => field.typeId === typeId && field.label === "Half budget",
    )!;
    expect(budget).toBeDefined();
    expect(half).toBeDefined();
    const layoutChange = ProviderConfigurationChangeSchema.parse({
      expectedRevision: model.revision,
      idempotencyKey: randomUUID(),
      operations: [
        {
          operation: "putType",
          type: {
            ...type,
            description: "Projects tracked through the protocol",
          },
        },
      ],
    });
    const layoutPreview = z
      .object({ result: ConfigurationPreviewSchema })
      .parse(
        await call("configure_record_model", {
          action: "preview",
          change: layoutChange,
        }),
      );
    expect(layoutPreview.result.valid).toBe(true);
    const layout = z
      .object({ result: RecordOperationResultSchema })
      .parse(
        await call("configure_record_model", {
          action: "apply",
          change: layoutChange,
        }),
      );
    const revision = layout.result.schemaRevision;
    const created = z.object({ result: RecordOperationResultSchema }).parse(
      await call("mutate_crm_record", {
        expectedRevision: revision,
        idempotencyKey: randomUUID(),
        mutation: {
          action: "create",
          typeId,
          fields: [
            {
              fieldId: type.primaryFieldId,
              value: { kind: "text", value: "Protocol project" },
            },
            {
              fieldId: budget.id,
              value: { kind: "decimal", value: "68.5", currency: null },
            },
          ],
        },
      }),
    );
    if (created.result.status !== "completed")
      throw new Error("The protocol record was not completed");
    const ref = created.result.refs[0];
    const { untrustedTextHandling: _handling, ...readRecord } = z
      .looseObject({ untrustedTextHandling: z.string().optional() })
      .parse(await call("read_crm_record", ref));
    const record = RecordDtoSchema.parse(readRecord);
    expect(
      record.fields.find((field) => field.fieldId === half.id)?.result,
    ).toEqual({
      state: "value",
      value: { kind: "decimal", value: "34.25", currency: null },
    });
    await call("manage_data_views", {
      action: "config",
      surfaceKey: `records:${typeId}`,
      section: "overview",
    });
    const view = ManageDataViewsResultSchema.parse(
      await call("manage_data_views", {
        action: "create",
        surfaceKey: `records:${typeId}`,
        name: "Protocol projects",
        state: { searchTerm: "Protocol project" },
      }),
    );
    const measure = {
      source: { typeId },
      aggregation: "sum",
      valueFieldId: half.id,
      groupBy: null,
    };
    const result = RecordMeasureResultSchema.parse(
      await call("query_crm_measure", measure),
    );
    expect(result.total).toEqual({
      count: 1,
      result: {
        state: "value",
        value: { kind: "decimal", value: "34.25", currency: null },
      },
    });
    await call("manage_widgets", {
      action: "create",
      name: "Protocol half budgets",
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
      measure,
      displayOptions: { displayType: "verticalBarChart", showLegend: true },
    });
    const pendingActions = new Set<Request>();
    const settleAction = (request: Request) => pendingActions.delete(request);
    page.on("request", (request) => {
      if (
        request.method() !== "POST" ||
        !new URL(request.url()).pathname.startsWith(companyPath(companyId, "/records/"))
      )
        return;
      pendingActions.add(request);
    });
    page.on("requestfinished", settleAction);
    page.on("requestfailed", settleAction);
    const unreadIds = serverActionIds(
      "app/[locale]/(protected)/w/[workspace]/inbox/actions.ts",
      "getUnreadThreadCountAction",
    );
    // Once hydrated, the sidebar polls the Inbox unread count. Self-hosted has no Inbox (it is Cloud-only), so there
    // the record link carrying React's props is the hydration signal.
    const hydrated =
      e2eAppMode() === "self-hosted"
        ? null
        : page.waitForResponse((response) =>
            invokesServerAction(response.request(), unreadIds),
          );
    expect(view.link).toMatch(/^https?:\/\//);
    const viewUrl = new URL(view.link ?? "");
    expect(viewUrl.pathname).toContain(`/w/${companySlug(companyId)}/records/`);
    await page.goto(`/en${viewUrl.pathname}${viewUrl.search}`);
    await expect(
      recordItem(page, "Protocol project"),
    ).toBeVisible();
    await expect(
      page
        .locator("#global-data-views")
        .getByRole("link", { name: "Protocol projects", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    if (isMobile)
      await expect(
        recordItem(page, "Protocol project").getByRole("group", {
          name: "Half budget",
          exact: true,
        }),
      ).toContainText("34.25");
    else {
      await expect(
        page.getByRole("columnheader", { name: "Half budget", exact: false }),
      ).toBeVisible();
      await expect(
        page.getByRole("cell", { name: "34.25", exact: true }),
      ).toBeVisible();
    }
    await page.screenshot({
      path: testInfo.outputPath("mcp-configured-projects.png"),
      animations: "disabled",
    });
    if (hydrated) await hydrated;
    else
      await expectHydrated(
        recordItem(page, "Protocol project"),
      );
    await expect.poll(() => pendingActions.size, { timeout: 30000 }).toBe(0);
    await page.goto(companyPath(companyId, "/dashboard"));
    const widget = page
      .locator('[data-uid="app-card"]')
      .filter({
        has: page.getByRole("heading", {
          name: "Protocol half budgets",
          exact: true,
        }),
      });
    await expect(
      widget.getByText("Overall: 34.25", { exact: true }),
    ).toBeVisible();
    const persisted = await database.query(
      'SELECT "fieldId",trim_scale("decimalValue")::text AS value FROM "RecordValue" WHERE "companyId"=$1 AND "typeId"=$2 AND "recordId"=$3 AND "fieldId"=ANY($4::text[]) ORDER BY "fieldId"',
      [companyId, typeId, ref.recordId, [budget.id, half.id]],
    );
    expect(persisted.rows).toEqual(
      [
        { fieldId: budget.id, value: "68.5" },
        { fieldId: half.id, value: "34.25" },
      ].sort((a, b) => a.fieldId.localeCompare(b.fieldId)),
    );
    expect(errors).toEqual([]);
  } finally {
    await client.close();
    await database.query('DELETE FROM "Apikey" WHERE id=$1', [credential.id]);
  }
});

test("shows the API key a record was changed through next to the person in its history, over MCP and REST", async ({
  page,
  database,
  workspace,
  companyId,
}, testInfo) => {
  test.setTimeout(240000);
  const errors = collectPageErrors(page);
  const { baseUrl } = localE2eEnvironment();
  const mcpKey = await mintApiKey(database, workspace, "Claude Desktop");
  const restKey = await mintApiKey(database, workspace, "Zapier sync");
  const typeId = presetId(companyId, "organization");
  const fieldId = presetId(companyId, "organization.name");
  const client = new Client({ name: "history-attribution", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/v1/mcp`), {
    requestInit: { headers: { "x-api-key": mcpKey.key } },
  });
  const rest: APIRequestContext = await playwrightRequest.newContext({
    baseURL: baseUrl,
    extraHTTPHeaders: { "x-api-key": restKey.key },
  });
  const change = (expectedRevision: number, mutation: Record<string, unknown>) => ({
    expectedRevision,
    idempotencyKey: randomUUID(),
    mutation,
  });
  const rename = (expectedRevision: number, recordId: string, expectedVersion: number, name: string) =>
    change(expectedRevision, {
      action: "update",
      ref: { typeId, recordId },
      expectedVersion,
      fields: [{ fieldId, value: { kind: "text", value: name } }],
    });
  try {
    const model = await rest.post("/api/v1/model/read", { data: { typeIds: [typeId] } });
    expect(model.status()).toBe(200);
    const { revision } = (await model.json()) as { revision: number };

    const created = await rest.post("/api/v1/records/mutate", {
      data: change(revision, {
        action: "create",
        typeId,
        fields: [{ fieldId, value: { kind: "text", value: "Attributed history" } }],
      }),
    });
    expect(created.status(), await created.text()).toBe(200);
    const { refs } = (await created.json()) as { refs: Array<{ typeId: string; recordId: string }> };
    const recordId = refs.find((ref) => ref.typeId === typeId)?.recordId ?? "";
    expect(recordId).not.toBe("");

    await client.connect(transport);
    const viaMcp = await client.callTool({
      name: "mutate_crm_record",
      arguments: rename(revision, recordId, 1, "Attributed history over MCP"),
    });
    expect(viaMcp.isError).not.toBe(true);

    const viaRest = await rest.post("/api/v1/records/mutate", {
      data: rename(revision, recordId, 2, "Attributed history over REST"),
    });
    expect(viaRest.status(), await viaRest.text()).toBe(200);

    const stored = await database.query<{ kind: string; via: { kind: string; name: string } }>(
      'SELECT kind,via FROM "EventLog" WHERE "companyId"=$1 AND "subjectId"=$2 ORDER BY "createdAt","id"',
      [companyId, recordId],
    );
    expect(stored.rows).toEqual([
      { kind: "record.created", via: { kind: "apiKey", name: "Zapier sync" } },
      { kind: "record.updated", via: { kind: "apiKey", name: "Claude Desktop" } },
      { kind: "record.updated", via: { kind: "apiKey", name: "Zapier sync" } },
    ]);
    expect(JSON.stringify(stored.rows)).not.toContain(mcpKey.key);
    expect(JSON.stringify(stored.rows)).not.toContain(restKey.key);

    await page.goto(companyPath(companyId, `/records/${typeId}/${recordId}`));
    const history = page.locator('main [data-detail-panel="activities"]');
    if (!(await history.isVisible())) await page.getByRole("tab", { name: "Activities", exact: true }).click();
    await expect(history).toBeVisible();
    await expect(history.getByRole("button", { name: /via Zapier sync/ })).toHaveCount(2);
    const agent = history.getByRole("button", { name: /via Claude Desktop/ });
    await expect(agent).toHaveCount(1);
    await expect(agent).toContainText("via Claude Desktop");
    await history.screenshot({ path: testInfo.outputPath("record-history-via.png"), animations: "disabled" });

    await agent.click();
    const detail = page.getByRole("dialog");
    await expect(detail).toBeVisible();
    await expect(detail).toContainText("via Claude Desktop");
    await expect(detail).toContainText("Attributed history over MCP");
    await page.keyboard.press("Escape");

    await page.goto(companyPath(companyId, "/settings/activity"));
    await expect(page.getByRole("button", { name: /via Claude Desktop/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /via Zapier sync/ }).first()).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await client.close();
    await rest.dispose();
    await database.query('DELETE FROM "Apikey" WHERE id=ANY($1)', [[mcpKey.id, restKey.id]]);
  }
});
