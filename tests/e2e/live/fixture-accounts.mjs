// Finds the Unipile accounts of the two designated test inboxes in the development application, connects an inbox
// again when its account is gone or no longer running, and starts the receiver's initial sync again when it hangs. The
// fixture accounts are not pinned by id: an account that Unipile or a cleanup removed made every live check fail until
// someone noticed and committed new ids (2026-11-18, 2026-12-16). Only accounts whose identity is a designated test
// inbox (salted hashes in live-allowlist.mjs) are ever used. Never logs addresses, passwords or the key.
import { isTestInbox } from "./live-allowlist.mjs";

const API = "https://api.unipile.com";
/** The test inboxes' IMAP and SMTP provider (the same host imap-count.py reads). */
const MAIL_SERVERS = { imap: { host: "imap.forwardemail.net", port: 993 }, smtp: { host: "smtp.forwardemail.net", port: 465 } };
const MINUTE_MS = 60 * 1000;
const SYNC_TIMEOUT_MINUTES = 20;
/** The test inboxes sync within minutes; one that has been at it for longer than this never ends (2026-12-23). */
const SYNC_HANGS_AFTER_MINUTES = 30;
const SYNC_POLL_MS = 15000;

const normalize = (address) => String(address ?? "").trim().toLowerCase();
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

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

/**
 * Connects the inbox, or reconnects `accountId` in place so a stale account is never duplicated. The email backfill
 * check needs the inbox's whole history, which Unipile lists only after an initial sync: only a restart switches it off.
 */
async function connectInbox({ apiKey, password, fetchImpl }, address, accountId, { initialSync = true } = {}) {
  const login = (server) => ({ user: address, password, host: server.host, port: server.port, encryption: "ssl" });
  const result = await unipile(
    apiKey,
    "/v2/auth/intent",
    {
      method: "POST",
      body: JSON.stringify({
        provider: "imap",
        credentials: { imap: login(MAIL_SERVERS.imap), smtp: login(MAIL_SERVERS.smtp) },
        config: { initial_sync_enable: initialSync },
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

/**
 * Starts the initial sync of an existing account again. Unipile begins a fresh one only when the setting goes from off
 * to on (startauthintent: "Re-enabling starts a fresh initial sync"); reconnecting alone leaves a hanging one as it is.
 */
async function restartInitialSync(context, address, accountId) {
  await connectInbox(context, address, accountId, { initialSync: false });
  await pause(context.pollMs);
  await connectInbox(context, address, accountId);
}

/**
 * Waits until the account is running and, where the history is needed, its initial sync has completed. A sync that
 * hangs is started again once; when the fresh one does not complete either, the run ends.
 */
async function waitUntilUsable(context, { role, address, needsHistory }, accountId) {
  const { apiKey, fetchImpl, log, pollMs } = context;
  const newDeadline = () => Date.now() + SYNC_TIMEOUT_MINUTES * MINUTE_MS;
  let deadline = newDeadline();
  let stopped = null;
  for (;;) {
    const account = await unipile(apiKey, `/v2/accounts/${accountId}`, {}, fetchImpl);
    if (!isTestInboxAccount(account)) throw new Error("A fixture account no longer belongs to a designated test inbox");
    if (["errored", "disconnected"].includes(account.status)) throw new Error(`The ${role} test inbox account is ${account.status}`);
    const shown = account.initial_sync;
    // Right after a restart Unipile can still show the sync that was stopped; the fresh one has another start.
    const isStopped = stopped !== null && shown?.started_at === stopped.started_at;
    const sync = (!isStopped && shown?.status) || "not started";
    if (account.status === "running" && (!needsHistory || sync === "completed")) return;
    if (needsHistory && sync === "failed") throw new Error(`The initial sync of the ${role} test inbox failed`);
    const minutesRunning = sync === "running" ? Math.floor((Date.now() - Date.parse(shown.started_at)) / MINUTE_MS) : 0;
    if (needsHistory && !stopped && minutesRunning > SYNC_HANGS_AFTER_MINUTES) {
      log(`the initial sync of the ${role} test inbox has been running for ${minutesRunning} min; switching it off and on once`);
      await restartInitialSync(context, address, accountId);
      stopped = shown;
      deadline = newDeadline();
      continue;
    }
    const state = `account ${account.status}, initial sync ${sync}`;
    if (Date.now() > deadline)
      throw new Error(
        `The ${role} test inbox was not ready after ${SYNC_TIMEOUT_MINUTES} min (${state})${stopped ? ", although its initial sync was switched off and on once; a maintainer has to look at the account at Unipile" : ""}`,
      );
    log(`waiting for the ${role} test inbox (${state})`);
    await pause(pollMs);
  }
}

/**
 * Returns `{ sender, receiver, reconnected }` account ids for the two designated test inboxes. An inbox without an
 * account is connected; one whose account is not running is reconnected in place, and so is a receiver without an
 * initial sync, which a run stopped in the middle of a restart leaves behind. Reconnecting submits only the fixture's
 * own credentials (docs/engineering/messaging.md). The sender only has to be running, because sending needs no history;
 * the receiver is returned once its initial sync has completed, too.
 */
export async function resolveFixtureAccounts({ apiKey, senderAddress, receiverAddress, password, log = () => {}, fetchImpl = fetch, pollMs = SYNC_POLL_MS }) {
  if (!isTestInbox(senderAddress) || !isTestInbox(receiverAddress)) throw new Error("The fixture addresses are not the designated test inboxes");
  const context = { apiKey, password, log, fetchImpl, pollMs };
  const inboxes = [
    { role: "sender", address: senderAddress, needsHistory: false },
    { role: "receiver", address: receiverAddress, needsHistory: true },
  ];
  const accounts = await listAccounts(apiKey, fetchImpl);
  const ids = {};
  const reconnected = [];
  for (const { role, address, needsHistory } of inboxes) {
    const existing = pickFixtureAccount(accounts, address);
    if (existing?.status === "running" && (!needsHistory || existing.initial_sync)) {
      ids[role] = existing.id;
      continue;
    }
    const problem = existing?.status === "running" ? "has no initial sync" : `is ${existing?.status}`;
    log(existing ? `the ${role} test inbox account ${problem}; reconnecting it` : `the ${role} test inbox has no Unipile account; connecting it`);
    ids[role] = await connectInbox(context, address, existing?.id);
    reconnected.push(role);
  }
  for (const inbox of inboxes) await waitUntilUsable(context, inbox, ids[inbox.role]);
  return { ...ids, reconnected };
}
