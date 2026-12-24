import { strict as assert } from "node:assert";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { test } from "node:test";

import { installNetworkGuard } from "./network-guard-core.mjs";

Object.assign(process.env, {
  TEST_TRANSPORT: "true",
  BASE_URL: "http://127.0.0.1:4181",
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:22038/browser_test",
});

const settings = {
  flag: "TEST_TRANSPORT",
  urls: ["BASE_URL", "DATABASE_URL"],
  databasePattern: /^\/browser_test$/,
  providers: [
    (input) => (String(input) === "https://provider.invalid/answer" ? Promise.resolve(new Response("stand-in")) : null),
  ],
};

test("refuses to start in an environment that is not isolated", () => {
  const isolated = { ...process.env };
  const untouched = globalThis.fetch;
  for (const change of [
    { TEST_TRANSPORT: "false" },
    { BASE_URL: "" },
    { BASE_URL: "https://example.invalid" },
    { DATABASE_URL: "postgresql://postgres:postgres@example.invalid/browser_test" },
    { DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:22038/customers" },
  ]) {
    Object.assign(process.env, isolated, change);
    assert.throws(() => installNetworkGuard(settings), /test transport/);
  }
  Object.assign(process.env, isolated);
  assert.equal(globalThis.fetch, untouched);
});

test("blocks external fetch, HTTP, HTTPS, TCP, and credentials disguised as a loopback host, and names the host", () => {
  installNetworkGuard(settings);
  for (const request of [
    () => fetch("https://example.invalid/private"),
    () => fetch(new Request("http://example.invalid/private")),
    () => fetch("https://127.0.0.1@example.invalid/private"),
    () => fetch("https://name:secret@example.invalid/private"),
    () => http.get("http://example.invalid"),
    () => https.request({ hostname: "example.invalid" }),
    () => https.request({ host: "example.invalid" }),
    () => http.request({ host: "example.invalid", createConnection: () => new net.Socket() }),
    () => net.connect({ host: "example.invalid", port: 443 }),
    () => new net.Socket().connect(443, "example.invalid"),
  ])
    assert.throws(request, /blocked a non-loopback connection to example\.invalid$/);
});

test("allows actual loopback requests", async () => {
  const server = http.createServer((_request, response) => response.end("local"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}`);
    assert.equal(await response.text(), "local");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("asks the stand-ins of the providers first", async () => {
  assert.equal(await (await fetch("https://provider.invalid/answer")).text(), "stand-in");
  assert.throws(() => fetch("https://provider.invalid/other"), /to provider\.invalid$/);
});
