// Finds the Unipile accounts of the two designated test inboxes in the development application, and connects an inbox
// again when its account is gone or no longer running. The fixture accounts are not pinned by id: an account that
// Unipile or a cleanup removed made every live check fail until someone noticed and committed new ids (2026-11-18,
// 2026-12-16). Only accounts whose identity is a designated test inbox (salted hashes in live-allowlist.mjs) are ever
// used. Never logs addresses, passwords or the key.
import { isTestInbox } from "./live-allowlist.mjs";

const API = "https://api.unipile.com";
/** The test inboxes' IMAP and SMTP provider (the same host imap-count.py reads). */
const MAIL_SERVERS = { imap: { host: "imap.forwardemail.net", port: 993 }, smtp: { host: "smtp.forwardemail.net", port: 465 } };
const SYNC_TIMEOUT_MS = 20 * 60 * 1000;
const SYNC_POLL_MS = 15000;

const normalize = (address) => String(address ?? "").trim().toLowerCase();

/** Whether a Unipile account is an IMAP account of a designated test inbox, whatever its status. */
export function isTestInboxAccount(account) {
  return account?.provider === "imap" && isTestInbox(account.name);
}

async function unipile(apiKey, path, init = {}, fetchImpl = fetch) {
  const response = await fetchImpl(`${API}${path}`, {
    ...init,
    headers: { "X-API-KEY": apiKey, accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Unipile ${init.method ?? "GET"} ${path.replace(/acc_[a-z0-9]+/gi, "{account}")} answered ${response.status} (${body?.type ?? "no type"})`);
  return body;
}

async function listAccounts(apiKey, fetchImpl) {
  const accounts = [];
  const seen = new Set();
  let cursor = "";
  do {
    seen.add(cursor);
    const page = await unipile(apiKey, `/v2/accounts?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, {}, fetchImpl);
    const items = page.data ?? page.items ?? [];
    accounts.push(...items);
    cursor = items.length ? (page.next_cursor ?? page.cursor ?? "") : "";
  } while (cursor && !seen.has(cursor));
  return accounts;
}

/**
 * The IMAP account of one test inbox: the newest running one, else the newest in any other status (to be reconnected
 * in place), else null. Never an account of another identity.
 */
export function pickFixtureAccount(accounts, address) {
  if (!isTestInbox(address)) throw new Error("Refusing a fixture address that is not a designated test inbox");
  const own = accounts
    .filter((account) => isTestInboxAccount(account) && normalize(account.name) === normalize(address))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return own.find((account) => account.status === "running") ?? own[0] ?? null;
}

/** Connects the inbox, or reconnects `accountId` in place so a stale account is never duplicated. */
async function connectInbox(apiKey, address, password, accountId, fetchImpl) {
  const login = (server) => ({ user: address, password, host: server.host, port: server.port, encryption: "ssl" });
  const result = await unipile(
    apiKey,
    "/v2/auth/intent",
    {
      method: "POST",
      body: JSON.stringify({
        provider: "imap",
        credentials: { imap: login(MAIL_SERVERS.imap), smtp: login(MAIL_SERVERS.smtp) },
        // The email backfill check needs the inbox's whole history, which Unipile lists only after an initial sync.
        config: { initial_sync_enable: true },
        ...(accountId ? { account_id: accountId } : {}),
      }),
    },
    fetchImpl,
  );
  if (result?.object === "AuthenticationCheckpoint")
    throw new Error(`Connecting a test inbox stopped at a ${result.checkpoint?.type ?? "provider"} checkpoint; a maintainer has to connect it`);
  const id = result?.id ?? result?.account_id ?? result?.account?.id ?? accountId;
  if (!id) throw new Error(`Connecting a test inbox returned no account (${result?.object ?? "empty answer"})`);
  // A reconnect must keep the account; a new one would leave the stale account behind as a duplicate.
  if (accountId && id !== accountId) throw new Error("Reconnecting a test inbox account created a different account; a maintainer has to remove the duplicate");
  return id;
}

async function waitUntilSynced(apiKey, id, log, fetchImpl, pollMs) {
  const deadline = Date.now() + SYNC_TIMEOUT_MS;
  for (;;) {
    const account = await unipile(apiKey, `/v2/accounts/${id}`, {}, fetchImpl);
    if (!isTestInboxAccount(account)) throw new Error("A fixture account no longer belongs to a designated test inbox");
    const sync = account.initial_sync?.status ?? "completed";
    if (account.status === "running" && sync === "completed") return;
    if (sync === "failed" || ["errored", "disconnected"].includes(account.status))
      throw new Error(`A test inbox account is ${account.status} with initial sync ${sync}`);
    if (Date.now() > deadline) throw new Error(`A test inbox account did not finish its initial sync in ${SYNC_TIMEOUT_MS / 60000} min`);
    log(`waiting for the initial sync of a test inbox account (${account.status}, ${sync})`);
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/**
 * Returns `{ sender, receiver, reconnected }` account ids for the two designated test inboxes. An inbox without an
 * account is connected; one whose account is not running is reconnected in place. Reconnecting submits only the
 * fixture's own credentials (docs/engineering/messaging.md). Both accounts are returned only once running and synced.
 */
export async function resolveFixtureAccounts({ apiKey, senderAddress, receiverAddress, password, log = () => {}, fetchImpl = fetch, pollMs = SYNC_POLL_MS }) {
  if (!isTestInbox(senderAddress) || !isTestInbox(receiverAddress)) throw new Error("The fixture addresses are not the designated test inboxes");
  const accounts = await listAccounts(apiKey, fetchImpl);
  const ids = {};
  const reconnected = [];
  for (const [role, address] of [["sender", senderAddress], ["receiver", receiverAddress]]) {
    const existing = pickFixtureAccount(accounts, address);
    if (existing?.status === "running") {
      ids[role] = existing.id;
      continue;
    }
    log(existing ? `the ${role} test inbox account is ${existing.status}; reconnecting it` : `the ${role} test inbox has no Unipile account; connecting it`);
    ids[role] = await connectInbox(apiKey, address, password, existing?.id, fetchImpl);
    reconnected.push(role);
  }
  for (const role of ["sender", "receiver"]) await waitUntilSynced(apiKey, ids[role], log, fetchImpl, pollMs);
  return { ...ids, reconnected };
}
