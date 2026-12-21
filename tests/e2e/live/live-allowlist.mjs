// The allowlist of the live checks: the two designated Unipile test inboxes (as salted SHA-256 hashes, so the addresses
// stay out of the repository) and the fixture accounts that own them, plus the decision for every Unipile request.
import { createHash } from "node:crypto";

export const ALLOWLIST_SALT = "customermates-live-check-v1:";
/** sha256(salt + lower-cased address) of the two Unipile test inboxes; nothing else may receive a live email. */
export const TEST_INBOX_HASHES = new Set([
  "341c5e03b00255b08be709c8206e4a3c4837d9b642174de801bb6c7502ecaadf",
  "827f7e75e26d52a03ac3e4cbbf186bab818eb4e46c8e7b75a249db3f2b6333bf",
]);
/**
 * The Unipile accounts that own those inboxes. scripts/verify/live-checks.mjs finds them by identity before every run
 * (tests/e2e/live/fixture-accounts.mjs) and passes them on, so a removed and reconnected inbox needs no code change.
 */
export const SENDER_ACCOUNT = process.env.CRM_LIVE_SENDER_ACCOUNT ?? "";
export const RECEIVER_ACCOUNT = process.env.CRM_LIVE_RECEIVER_ACCOUNT ?? "";
export const TEST_ACCOUNT_IDS = new Set([SENDER_ACCOUNT, RECEIVER_ACCOUNT].filter((id) => /^acc_[a-z0-9]+$/i.test(id)));
export const UNIPILE_HOST = "api.unipile.com";
export const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function inboxHash(address) {
  return createHash("sha256").update(ALLOWLIST_SALT + String(address).trim().toLowerCase()).digest("hex");
}

export function isTestInbox(address) {
  return TEST_INBOX_HASHES.has(inboxHash(address));
}

function addresses(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => String(typeof item === "string" ? item : (item?.identifier ?? item?.email ?? "")));
}

async function formBody(input, init) {
  if (init?.body instanceof FormData) return init.body;
  if (input instanceof Request && /multipart\/form-data/i.test(input.headers.get("content-type") ?? "")) return input.clone().formData();
  const contentType = init?.headers ? new Headers(init.headers).get("content-type") ?? "" : "";
  if (/multipart\/form-data/i.test(contentType) && (init.body instanceof ArrayBuffer || ArrayBuffer.isView(init.body)))
    return new Response(init.body, { headers: { "content-type": contentType } }).formData();
  return null;
}

/** The recipients and account of a multipart send (an email with attachments), in the shape of a JSON send body. */
function formSend(form) {
  const body = { account_id: form.get("account_id") ?? undefined, to: [], cc: [], bcc: [] };
  for (const [key, value] of form.entries()) {
    const match = /^(to|cc|bcc)\[\d+\](?:\[(email|identifier)\])?$/.exec(key);
    if (match && typeof value === "string") body[match[1]].push(value);
  }
  return body;
}

async function bodyText(input, init) {
  if (input instanceof Request) return input.clone().text();
  if (typeof init?.body === "string") return init.body;
  if (init?.body instanceof URLSearchParams) return init.body.toString();
  if (init?.body instanceof ArrayBuffer || ArrayBuffer.isView(init?.body)) return new TextDecoder().decode(init.body);
  return null;
}

/**
 * Decides an Unipile request; returns null to forward it, or the refusal status and reason. `verifyAccount`, when given,
 * is asked about the sending account once the other checks pass (the guard confirms with Unipile that it is a running
 * IMAP account of a test inbox, so a wrong account id passed in the environment cannot send).
 */
export async function unipileDecision(method, url, input, init, { verifyAccount } = {}) {
  if (method === "GET" || method === "HEAD") return null;
  const send = /^\/v2\/([^/]+)\/emails\/send$/.exec(url.pathname) ?? /^\/api\/v1\/emails$/.test(url.pathname);
  if (method !== "POST" || !send) return { status: 403, reason: `${method} ${url.pathname.replace(/acc_[a-z0-9]+/gi, "{account}")} is not allowed` };
  const form = await formBody(input, init).catch(() => null);
  const text = form ? null : await bodyText(input, init).catch(() => null);
  let body = form ? formSend(form) : null;
  try {
    if (!form) body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const account = Array.isArray(send) ? send[1] : body?.account_id;
  const recipients = [...addresses(body?.to), ...addresses(body?.cc), ...addresses(body?.bcc)];
  if (!TEST_ACCOUNT_IDS.has(account)) return { status: 422, reason: "the sending account is not a fixture account" };
  if (recipients.length === 0 || !recipients.every(isTestInbox)) return { status: 422, reason: "a recipient is not a designated test inbox" };
  if (verifyAccount && !(await verifyAccount(account).catch(() => false)))
    return { status: 422, reason: "the sending account is not a test inbox account" };
  return null;
}

