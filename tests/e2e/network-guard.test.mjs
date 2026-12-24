import { strict as assert } from "node:assert";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { localAgentKeyPrefix, readAgentProviderChecks } from "./local-agent-provider.mjs";
import {
  chatMessageRefused,
  readAcceptedChatMessages,
  readRemovedAccounts,
  responseLostAfterAcceptance,
  sentCopyUnavailable,
} from "./local-email-provider.mjs";

Object.assign(process.env, {
  CRM_LOCAL_TEST_TRANSPORT: "true",
  BASE_URL: "http://127.0.0.1:4181",
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:22038/crm_e2e",
  DIRECT_URL: "postgresql://postgres:postgres@127.0.0.1:22038/crm_e2e",
  WORKFLOW_LOCAL_BASE_URL: "http://127.0.0.1:4181",
});
await import("./network-guard.mjs");

test("fails closed when an inherited environment is not isolated", () => {
  const guard = fileURLToPath(new URL("./network-guard.mjs", import.meta.url));
  for (const change of [
    { CRM_LOCAL_TEST_TRANSPORT: "false" },
    { BASE_URL: "https://example.invalid" },
    { DATABASE_URL: "postgresql://postgres:postgres@example.invalid/crm_e2e" },
    { DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:22038/customermates" },
    { DIRECT_URL: "postgresql://postgres:postgres@example.invalid/crm_e2e" },
    { WORKFLOW_LOCAL_BASE_URL: "https://example.invalid" },
  ]) {
    const result = spawnSync(process.execPath, ["--import", guard, "--eval", "process.exit(0)"], {
      env: { ...process.env, ...change },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0, Object.keys(change).join());
    assert.match(result.stderr, /test transport/);
  }
});

test("intercepts synthetic email delivery and adoption without accepting other provider requests", async () => {
  process.env.UNIPILE_API_KEY = "e2e-local-provider-no-network";
  const account = "e2e_local_00000000-0000-4000-8000-000000000001";
  const headers = { "X-API-KEY": process.env.UNIPILE_API_KEY, "Content-Type": "application/json" };
  try {
    const response = await fetch(`https://api.unipile.com/v2/${account}/emails/send`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: { email: "sender@example.test" },
        to: [{ email: "recipient@example.test" }],
        subject: "Local delivery",
        html: "<p>Local only</p>",
      }),
    });
    const { id } = await response.json();
    assert.match(id, /^e2e_email_/);
    const stored = await fetch(`https://api.unipile.com/v2/${account}/emails/${id}`, { headers });
    assert.deepEqual((await stored.json()).to, [{ email: "recipient@example.test" }]);
    for (const url of [
      "https://api.unipile.com/v2/real-account/emails/send",
      `https://api.unipile.com/v2/${account}/accounts`,
      `https://api.unipile.com/v2/${account}/emails/send?external=true`,
      `https://api.unipile.com:4433/v2/${account}/emails/send`,
    ])
      assert.throws(() => fetch(url, { method: "POST", headers }), /blocked a non-loopback connection/);
    assert.throws(
      () => fetch(`https://api.unipile.com/v2/${account}/emails/send`, { method: "POST" }),
      /blocked a non-loopback connection/,
    );
    await assert.rejects(
      fetch(`https://api.unipile.com/v2/${account}/emails/send`, {
        method: "POST",
        headers,
        body: JSON.stringify({ from: { email: "sender@example.test" }, to: [{ email: "recipient@example.com" }] }),
      }),
      /synthetic fixture mail/,
    );
  } finally {
    delete process.env.UNIPILE_API_KEY;
  }
});

test("records accepted synthetic mail only in the ledger the run names and fakes a lost answer and a missing copy", async () => {
  process.env.UNIPILE_API_KEY = "e2e-local-provider-no-network";
  const ledger = join(mkdtempSync(join(tmpdir(), "crm-e2e-ledger-")), "local-email-ledger.jsonl");
  const account = "e2e_local_00000000-0000-4000-8000-000000000002";
  const headers = { "X-API-KEY": process.env.UNIPILE_API_KEY, "Content-Type": "application/json" };
  const send = (subject) =>
    fetch(`https://api.unipile.com/v2/${account}/emails/send`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: { email: "sender@example.test" },
        to: [{ email: "recipient@example.test" }],
        subject,
        html: "<p>Local only</p>",
      }),
    });
  const subjects = () =>
    existsSync(ledger)
      ? readFileSync(ledger, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line).subject)
      : [];
  try {
    await send("Delivery without a ledger");
    assert.deepEqual(subjects(), []);

    process.env.CRM_E2E_EMAIL_LEDGER = ledger;
    const lost = await send(`Lost answer ${responseLostAfterAcceptance}`);
    assert.equal(lost.status, 504);
    const unreadable = await send(`Unreadable copy ${sentCopyUnavailable}`);
    const { id } = await unreadable.json();
    const copy = await fetch(`https://api.unipile.com/v2/${account}/emails/${id}`, { headers });
    assert.equal(copy.status, 404);
    assert.deepEqual(subjects(), [
      `Lost answer ${responseLostAfterAcceptance}`,
      `Unreadable copy ${sentCopyUnavailable}`,
    ]);
  } finally {
    delete process.env.UNIPILE_API_KEY;
    delete process.env.CRM_E2E_EMAIL_LEDGER;
  }
});

test("accepts synthetic chat messages only, records them and fakes a refused one and a lost answer", async () => {
  process.env.UNIPILE_API_KEY = "e2e-local-provider-no-network";
  const providerDirectory = mkdtempSync(join(tmpdir(), "crm-e2e-provider-"));
  process.env.CRM_E2E_PROVIDER_DIRECTORY = providerDirectory;
  const account = "e2e_local_00000000-0000-4000-8000-000000000004";
  const chatId = "e2e_chat_00000000-0000-4000-8000-000000000005";
  const headers = { "X-API-KEY": process.env.UNIPILE_API_KEY, "Content-Type": "application/json" };
  const post = (path, body, init = {}) =>
    fetch(`https://api.unipile.com/v2/${path}`, { method: "POST", headers, body: JSON.stringify(body), ...init });
  const reply = (text) => post(`${account}/chats/${chatId}/messages/send`, { text });
  const start = (users_ids, text = "Hello") => post(`${account}/chats/send`, { text, users_ids });
  const accepted = () =>
    readAcceptedChatMessages(providerDirectory).map(({ chatId, recipients, text }) => ({ chatId, recipients, text }));
  try {
    assert.deepEqual(accepted(), []);
    assert.match((await (await reply("Reply")).json()).message_id, /^e2e_chat_message_/);
    const started = await (await start(["+12025550101"])).json();
    assert.match(started.chat_id, /^e2e_chat_[a-f0-9-]{36}$/);
    assert.match(started.message_id, /^e2e_chat_message_/);

    const refused = await reply(`Not this one ${chatMessageRefused}`);
    assert.equal(refused.status, 422);
    assert.equal((await refused.json()).type, "provider/unprocessable_entity");
    const lost = await reply(`Perhaps this one ${responseLostAfterAcceptance}`);
    assert.equal(lost.status, 504);
    const messages = [
      { chatId, recipients: [], text: "Reply" },
      { chatId: started.chat_id, recipients: ["+12025550101"], text: "Hello" },
      { chatId, recipients: [], text: `Perhaps this one ${responseLostAfterAcceptance}` },
    ];
    assert.deepEqual(accepted(), messages);

    for (const request of [
      () => post(`real-account/chats/${chatId}/messages/send`, { text: "Reply" }),
      () => post(`${account}/chats/real-chat/messages/send`, { text: "Reply" }),
      () => post(`${account}/chats/${chatId}/messages/send?external=true`, { text: "Reply" }),
      () => post(`${account}/chats/${chatId}/messages/send`, { text: "Reply" }, { headers: {} }),
      () => post(`${account}/chats/${chatId}`, { text: "Reply" }),
    ])
      assert.throws(request, /blocked a non-loopback connection/);
    for (const request of [() => reply(" "), () => start([]), () => start(["+12025550101", "+442079460100"])])
      await assert.rejects(request, /synthetic chat messages/);
    assert.deepEqual(accepted(), messages);
  } finally {
    delete process.env.UNIPILE_API_KEY;
    delete process.env.CRM_E2E_PROVIDER_DIRECTORY;
  }
});

test("answers Lemon Squeezy checkout, subscription and seat calls locally only with the local key", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const provider = await import("./local-lemonsqueezy-provider.mjs");
  const directory = mkdtempSync(join(tmpdir(), "lemonsqueezy-guard-"));
  const headers = {
    Authorization: `Bearer ${provider.localLemonSqueezyKey}`,
    "Content-Type": "application/vnd.api+json",
  };
  process.env.CRM_E2E_PROVIDER_DIRECTORY = directory;
  try {
    assert.throws(() => fetch("https://api.lemonsqueezy.com/v1/checkouts", { method: "POST", headers }), /blocked/);
    process.env.LEMONSQUEEZY_API_KEY = provider.localLemonSqueezyKey;
    const createCheckout = (attributes) =>
      fetch("https://api.lemonsqueezy.com/v1/checkouts", {
        method: "POST",
        headers,
        body: JSON.stringify({
          data: {
            attributes,
            relationships: {
              store: { data: { id: provider.localLemonSqueezyStoreId } },
              variant: { data: { id: provider.localLemonSqueezyVariants.pro } },
            },
          },
        }),
      });
    const checkout = await createCheckout({
      checkout_data: { custom: { company_id: "company-1" } },
      product_options: { name: "Bergmann Steuern" },
    });
    assert.equal(checkout.status, 201);
    assert.match(
      (await checkout.json()).data.attributes.url,
      /^https:\/\/customermates\.lemonsqueezy\.com\/checkout\/custom\//,
    );
    assert.equal((await createCheckout({ checkout_data: { custom: { company_id: "company-2" } } })).status, 201);
    assert.deepEqual(
      provider
        .readLocalCheckouts(directory)
        .map(({ custom, productName }) => ({ custom, productName }))
        .sort((left, right) => left.custom.company_id.localeCompare(right.custom.company_id)),
      [
        { custom: { company_id: "company-1" }, productName: "Bergmann Steuern" },
        { custom: { company_id: "company-2" }, productName: null },
      ],
    );
    const { id, itemId } = provider.newLocalSubscriptionIds();
    provider.writeLocalSubscription(directory, {
      id,
      itemId,
      companyId: "company-1",
      quantity: 1,
      attributes: { status: "active" },
    });
    const subscription = await fetch(`https://api.lemonsqueezy.com/v1/subscriptions/${id}`, { headers });
    assert.equal((await subscription.json()).data.attributes.first_subscription_item.quantity, 1);
    const seats = await fetch(`https://api.lemonsqueezy.com/v1/subscription-items/${itemId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ data: { attributes: { quantity: 3 } } }),
    });
    assert.equal(seats.status, 200);
    assert.deepEqual(provider.readLocalSubscription(directory, id).quantityUpdates, [3]);
    assert.equal((await fetch("https://api.lemonsqueezy.com/v1/subscriptions/123", { headers })).status, 404);
    assert.throws(() => fetch("https://api.lemonsqueezy.com/v1/stores/1", { headers }), /blocked/);
    assert.throws(
      () =>
        fetch(`https://api.lemonsqueezy.com/v1/subscriptions/${id}`, { headers: { Authorization: "Bearer other" } }),
      /blocked/,
    );
  } finally {
    delete process.env.LEMONSQUEEZY_API_KEY;
    delete process.env.CRM_E2E_PROVIDER_DIRECTORY;
    rmSync(directory, { recursive: true, force: true });
  }
});

test("captures Resend e-mails locally only with the local key and a message Resend would accept", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { Resend } = await import("resend");
  const provider = await import("./local-resend-provider.mjs");
  const directory = mkdtempSync(join(tmpdir(), "resend-guard-"));
  const message = {
    from: `Customermates <${provider.localResendSender}>`,
    to: "person@example.test",
    subject: "Local notice",
    html: "<p>Local only</p>",
  };
  const post = (authorization, path = "/emails") =>
    fetch(`https://api.resend.com${path}`, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify(message),
    });
  process.env.CRM_E2E_PROVIDER_DIRECTORY = directory;
  try {
    assert.throws(() => post(`Bearer ${provider.localResendKey}`), /blocked a non-loopback connection/);
    Object.assign(process.env, provider.localResendEnvironment());
    const sent = await new Resend(provider.localResendKey).emails.send(message);
    assert.equal(sent.error, null);
    assert.deepEqual(
      provider.readLocalEmails(directory).map(({ id, from, to, subject, html }) => ({ id, from, to, subject, html })),
      [
        {
          id: sent.data.id,
          from: message.from,
          to: ["person@example.test"],
          subject: "Local notice",
          html: message.html,
        },
      ],
    );
    const refused = await new Resend(provider.localResendKey).emails.send({ ...message, from: "XXX" });
    assert.equal(refused.error?.name, "validation_error");
    assert.throws(() => post("Bearer another-key"), /blocked a non-loopback connection/);
    assert.throws(
      () => post(`Bearer ${provider.localResendKey}`, "/emails/batch"),
      /blocked a non-loopback connection/,
    );
    assert.throws(() => post(`Bearer ${provider.localResendKey}`, "/domains"), /blocked a non-loopback connection/);
    assert.equal(provider.readLocalEmails(directory).length, 1);
  } finally {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_OPERATOR_EMAIL;
    delete process.env.CRM_E2E_PROVIDER_DIRECTORY;
    rmSync(directory, { recursive: true, force: true });
  }
});

test("issues local OAuth tokens only to the local clients and only for the PKCE verifier of the code", async () => {
  const { createHash } = await import("node:crypto");
  const provider = await import("./local-oauth-provider.mjs");
  const verifier = "local-verifier-".repeat(4);
  const redirectUri = "http://127.0.0.1:4181/api/auth/callback/google";
  const code = provider.localOAuthCode({
    provider: "google",
    identity: { sub: "1", email: "person@example.test", name: "Local Person" },
    codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
    redirectUri,
  });
  const exchange = (fields) =>
    fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
        client_id: provider.localOAuthClients.google.id,
        client_secret: provider.localOAuthClients.google.secret,
        ...fields,
      }),
    });
  assert.throws(() => exchange({}), /blocked a non-loopback connection/);
  Object.assign(process.env, provider.localOAuthEnvironment("google"));
  try {
    const issued = await exchange({});
    assert.equal(issued.status, 200);
    const claims = JSON.parse(Buffer.from((await issued.json()).id_token.split(".")[1], "base64url").toString());
    assert.equal(claims.email, "person@example.test");
    assert.equal(claims.email_verified, true);
    assert.equal((await exchange({ code_verifier: "another-verifier" })).status, 400);
    assert.equal((await exchange({ redirect_uri: "http://127.0.0.1:4181/elsewhere" })).status, 400);
    assert.equal((await exchange({ client_secret: "wrong" })).status, 401);
  } finally {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
  }
});

test("answers the three AI provider key checks locally, accepts only synthetic keys and never takes the key from the address", async () => {
  const providerDirectory = mkdtempSync(join(tmpdir(), "crm-e2e-agent-provider-"));
  process.env.CRM_E2E_PROVIDER_DIRECTORY = providerDirectory;
  const valid = `${localAgentKeyPrefix}0001`;
  try {
    assert.deepEqual(readAgentProviderChecks(providerDirectory), []);
    const anthropic = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": valid } });
    assert.equal(anthropic.status, 200);
    const openai = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${valid}` } });
    assert.equal(openai.status, 200);
    const google = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": valid },
    });
    assert.equal(google.status, 200);
    assert.equal(
      (await fetch("https://api.anthropic.com/v1/models", { headers: { "x-api-key": "sk-real-looking" } })).status,
      401,
    );
    assert.equal(
      (await fetch("https://generativelanguage.googleapis.com/v1beta/models", { headers: { "x-goog-api-key": "nope" } }))
        .status,
      400,
    );
    assert.deepEqual(
      readAgentProviderChecks(providerDirectory).map(({ provider, accepted }) => [provider, accepted]),
      [
        ["anthropic", true],
        ["openai", true],
        ["google", true],
        ["anthropic", false],
        ["google", false],
      ],
    );
    assert.doesNotMatch(readFileSync(join(providerDirectory, "agent-provider", "checks.jsonl"), "utf8"), /e2e-valid|sk-real/);
    for (const request of [
      () => fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${valid}`),
      () => fetch("https://api.openai.com/v1/chat/completions", { headers: { authorization: `Bearer ${valid}` } }),
      () => fetch("https://api.anthropic.com:4433/v1/models", { headers: { "x-api-key": valid } }),
    ])
      assert.throws(request, /blocked a non-loopback connection/);
  } finally {
    delete process.env.CRM_E2E_PROVIDER_DIRECTORY;
  }
});

test("removes only synthetic provider accounts and records each removal in the run's provider directory", async () => {
  process.env.UNIPILE_API_KEY = "e2e-local-provider-no-network";
  const providerDirectory = mkdtempSync(join(tmpdir(), "crm-e2e-provider-"));
  process.env.CRM_E2E_PROVIDER_DIRECTORY = providerDirectory;
  const account = "e2e_local_00000000-0000-4000-8000-000000000003";
  const headers = { "X-API-KEY": process.env.UNIPILE_API_KEY };
  const remove = (id, init = {}) =>
    fetch(`https://api.unipile.com/v2/accounts/${id}`, { method: "DELETE", headers, ...init });
  try {
    assert.deepEqual(readRemovedAccounts(providerDirectory), []);
    const removed = await remove(account);
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { object: "AccountDeleted" });
    await remove(account);
    assert.deepEqual(readRemovedAccounts(providerDirectory), [account, account]);
    for (const request of [
      () => remove("real-account"),
      () => remove(account, { method: "GET" }),
      () => remove(account, { headers: {} }),
      () => fetch(`https://api.unipile.com/v2/accounts/${account}?external=true`, { method: "DELETE", headers }),
    ])
      assert.throws(request, /blocked a non-loopback connection/);
    assert.deepEqual(readRemovedAccounts(providerDirectory), [account, account]);
  } finally {
    delete process.env.UNIPILE_API_KEY;
    delete process.env.CRM_E2E_PROVIDER_DIRECTORY;
  }
});
