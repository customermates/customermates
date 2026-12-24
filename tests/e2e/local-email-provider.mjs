import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const localProviderKey = "e2e-local-provider-no-network";
export const localWebhookSecret = "e2e-local-unipile-webhook-secret";
export const responseLostAfterAcceptance = "[response lost after acceptance]";
export const sentCopyUnavailable = "[sent copy unavailable]";
export const chatMessageRefused = "[chat message refused]";
const emails = new Map();
const syntheticEmail = (value) => typeof value === "string" && /^[^@\s]+@[^@\s]+\.test$/.test(value);
// The numbers 555-0100 to 555-0199 of every North American area code belong to nobody.
const syntheticNumber = (value) => typeof value === "string" && /^\+1\d{3}55501\d{2}$/.test(value);
const responseLost = () =>
  Response.json({ type: "api/proxy_timeout", status: 504, title: "Gateway timeout" }, { status: 504 });

function recordAcceptedEmail(entry) {
  const file = process.env.CRM_E2E_EMAIL_LEDGER;
  if (!file) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

function runFile(providerDirectory, name) {
  if (!providerDirectory) throw new Error("The local provider requires the run's provider directory");
  const directory = join(providerDirectory, "unipile");
  mkdirSync(directory, { recursive: true });
  return join(directory, name);
}

function readEntries(providerDirectory, name) {
  const file = runFile(providerDirectory, name);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function appendEntry(name, entry) {
  appendFileSync(runFile(process.env.CRM_E2E_PROVIDER_DIRECTORY, name), `${JSON.stringify(entry)}\n`);
}

export function readRemovedAccounts(providerDirectory) {
  return readEntries(providerDirectory, "removed-accounts.jsonl").map(({ accountId }) => accountId);
}

export function readAcceptedChatMessages(providerDirectory) {
  return readEntries(providerDirectory, "accepted-chat-messages.jsonl");
}

function removeAccount(accountId) {
  appendEntry("removed-accounts.jsonl", { accountId, removedAt: new Date().toISOString() });
  return Promise.resolve(Response.json({ object: "AccountDeleted" }));
}

// Hosted sign-in, simulated: the link points straight back to the requested redirect_uri, as if the user had
// finished the provider's page. The test then sends the signed account.add webhook itself.
async function createHostedLink(request) {
  const body = await request.json();
  const redirect = new URL(body.redirect_uri);
  if (!["localhost", "127.0.0.1"].includes(redirect.hostname))
    throw new Error("Local hosted sign-in returns only to the local test server");
  return Response.json({ object: "HostedAuthURL", link: redirect.href });
}

// An account the test connected through the simulated hosted sign-in (ids start with e2e_local_imap_).
function hostedAccount(accountId) {
  return Promise.resolve(
    Response.json({
      object: "Account",
      id: accountId,
      name: "onboarding-mailbox@example.test",
      provider: "IMAP",
      status: "running",
      initial_sync: { status: "completed" },
    }),
  );
}

export function localEmailRequest(input, init) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.origin !== "https://api.unipile.com" || process.env.UNIPILE_API_KEY !== localProviderKey) return null;
  if (url.pathname === "/v2/auth/link" && !url.search) {
    const request = new Request(input, init);
    if (request.method === "POST" && request.headers.get("X-API-KEY") === localProviderKey)
      return createHostedLink(request);
    return null;
  }
  const hosted = url.pathname.match(/^\/v2\/accounts\/(e2e_local_imap_[a-f0-9-]{36})$/);
  if (hosted && !url.search) {
    const request = new Request(input, init);
    if (request.method === "GET" && request.headers.get("X-API-KEY") === localProviderKey)
      return hostedAccount(hosted[1]);
  }
  const removal = url.pathname.match(/^\/v2\/accounts\/(e2e_local_(?:imap_)?[a-f0-9-]{36})$/);
  if (removal && !url.search && !url.username && !url.password) {
    const request = new Request(input, init);
    if (request.method === "DELETE" && request.headers.get("X-API-KEY") === localProviderKey)
      return removeAccount(removal[1]);
    return null;
  }
  const chat = url.pathname.match(
    /^\/v2\/(e2e_local_[a-f0-9-]{36})\/chats\/(?:(e2e_chat_[a-f0-9-]{36})\/messages\/)?send$/,
  );
  if (chat && !url.search && !url.username && !url.password) {
    const request = new Request(input, init);
    if (request.method === "POST" && request.headers.get("X-API-KEY") === localProviderKey)
      return sendChatMessage(request, chat[1], chat[2]);
    return null;
  }
  const path = url.pathname.match(/^\/v2\/(e2e_local_[a-f0-9-]{36})\/emails\/(send|e2e_email_[a-f0-9-]{36})$/);
  if (!path || url.username || url.password) return null;
  const request = new Request(input, init);
  if (request.headers.get("X-API-KEY") !== localProviderKey || url.search) return null;
  if (path[2] === "send" && request.method === "POST") return sendEmail(request, path[1]);
  if (path[2] !== "send" && request.method === "GET") {
    const email = emails.get(`${path[1]}:${path[2]}`);
    if (!email) throw new Error("Local email transport requires its own accepted delivery");
    if (email.subject.includes(sentCopyUnavailable))
      return Promise.resolve(Response.json({ type: "errors/resource_not_found", status: 404 }, { status: 404 }));
    return Promise.resolve(Response.json(email));
  }
  return null;
}

async function sendEmail(request, accountId) {
  const body = await request.json();
  const recipients = [...(body.to ?? []), ...(body.cc ?? []), ...(body.bcc ?? [])];
  if (
    !syntheticEmail(body.from?.email) ||
    !body.to?.length ||
    !recipients.every((recipient) => syntheticEmail(recipient.email)) ||
    typeof body.subject !== "string" ||
    !body.subject.trim() ||
    typeof body.html !== "string" ||
    !body.html.trim() ||
    body.attachments?.length
  )
    throw new Error("Local email transport accepts synthetic fixture mail without attachments only");
  const id = `e2e_email_${randomUUID()}`;
  const email = {
    id,
    message_id: id,
    thread_id: `e2e_thread_${randomUUID()}`,
    subject: body.subject,
    body: body.html,
    date: new Date().toISOString(),
    from: [body.from],
    to: body.to,
    cc: body.cc ?? [],
    bcc: body.bcc ?? [],
    folders: ["e2e_sent"],
  };
  emails.set(`${accountId}:${id}`, email);
  recordAcceptedEmail({ accountId, id, subject: body.subject, email });
  if (body.subject.includes(responseLostAfterAcceptance)) return responseLost();
  return Response.json({ id, message_id: id });
}

// A message to the given chat, or without one the first message of a new chat.
async function sendChatMessage(request, accountId, chatId) {
  const body = await request.json();
  const recipients = chatId ? [] : [body.users_ids].flat();
  if (
    typeof body.text !== "string" ||
    !body.text.trim() ||
    body.attachments?.length ||
    !recipients.every(syntheticNumber) ||
    (!chatId && !recipients.length)
  )
    throw new Error("Local chat transport accepts synthetic chat messages without attachments only");
  if (body.text.includes(chatMessageRefused))
    return Response.json(
      { type: "provider/unprocessable_entity", status: 422, title: "Unprocessable entity" },
      { status: 422 },
    );
  const message = {
    accountId,
    chatId: chatId ?? `e2e_chat_${randomUUID()}`,
    id: `e2e_chat_message_${randomUUID()}`,
    recipients,
    text: body.text,
  };
  appendEntry("accepted-chat-messages.jsonl", message);
  if (body.text.includes(responseLostAfterAcceptance)) return responseLost();
  return Response.json({ ...(chatId ? {} : { chat_id: message.chatId }), message_id: message.id });
}
