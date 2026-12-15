import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { presetId } from "../../features/records/crm-preset";
import {
  MARKER_IN_INPUT_MESSAGE,
  UNTRUSTED_RECORD_TEXT_CLOSE,
  UNTRUSTED_RECORD_TEXT_OPEN,
} from "../../features/mcp-tools/untrusted-markers";
import { readModel } from "./api";
import { mintApiKey } from "./api-key";
import { expect, test } from "./fixtures";
import { localE2eEnvironment } from "./local-environment";
import { e2eAppMode } from "./workspace-switching";

// Runs against the built server, so the REST check in proxy.ts and the MCP check in executeMcpTool are the ones that
// ship. An agent that copies a marked value from a read into a write must not store the markers.

test.skip(e2eAppMode() === "demo", "Demo mode signs every visitor in as the shared demo account");

const marked = (text: string) => `${UNTRUSTED_RECORD_TEXT_OPEN}\n${text}\n${UNTRUSTED_RECORD_TEXT_CLOSE}`;

test("REST and MCP writes refuse a value that still carries an untrusted-content marker and accept it without", async ({
  database,
  workspace,
  companyId,
}) => {
  const { baseUrl } = localE2eEnvironment();
  const { key } = await mintApiKey(database, workspace, "Marker check");
  const typeId = presetId(companyId, "organization");
  const fieldId = presetId(companyId, "organization.name");
  const create = async (name: string) => ({
    expectedRevision: (await readModel(database, companyId)).revision,
    idempotencyKey: randomUUID(),
    mutation: { action: "create", typeId, fields: [{ fieldId, value: { kind: "text", value: name } }] },
  });
  const rest = async (name: string) =>
    fetch(`${baseUrl}/api/v1/records/mutate`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify(await create(name)),
    });
  const storedNames = async () =>
    (
      await database.query<{ name: string }>(
        `SELECT "textValue" AS name FROM "RecordValue" WHERE "companyId"=$1 AND "fieldId"=$2`,
        [companyId, fieldId],
      )
    ).rows.map((row) => row.name);

  const refused = await rest(marked("Marker REST Org"));
  expect(refused.status, "POST /api/v1/records/mutate with a marked name").toBe(400);
  const refusal = await refused.text();
  expect(JSON.parse(refusal)).toMatchObject({
    error: {
      kind: "validation",
      issues: [
        {
          path: ["mutation", "fields", 0, "value", "value"],
          message: MARKER_IN_INPUT_MESSAGE,
          customCode: "untrustedMarkerInInput",
        },
      ],
    },
  });
  expect(refusal).not.toMatch(/<{3}|>{3}/u);

  const accepted = await rest("Plain REST Org");
  expect(accepted.status, `POST /api/v1/records/mutate with a plain name: ${await accepted.clone().text()}`).toBe(200);

  const client = new Client({ name: "untrusted-marker-input", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/v1/mcp`), {
      requestInit: { headers: { "x-api-key": key } },
    }),
  );
  try {
    const mcpRefused = await client.callTool({ name: "mutate_crm_record", arguments: await create(marked("Marker MCP Org")) });
    expect(mcpRefused.isError, "mutate_crm_record with a marked name").toBe(true);
    const text = JSON.stringify(mcpRefused.content);
    expect(text).toContain(MARKER_IN_INPUT_MESSAGE);
    expect(text).not.toMatch(/<{3}|>{3}/u);

    const mcpAccepted = await client.callTool({ name: "mutate_crm_record", arguments: await create("Plain MCP Org") });
    expect(mcpAccepted.isError, JSON.stringify(mcpAccepted.content)).not.toBe(true);
  } finally {
    await client.close();
  }

  const names = await storedNames();
  expect(names).toEqual(expect.arrayContaining(["Plain REST Org", "Plain MCP Org"]));
  expect(names.some((name) => name?.includes("Marker"))).toBe(false);
});
