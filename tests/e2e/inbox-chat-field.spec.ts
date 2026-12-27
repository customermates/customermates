import type { Locator, Page } from "@playwright/test";
import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import { detectKeyboardPlatform } from "@/components/keyboard/key-matching";

import { createRecord, postOk } from "./api";
import { pagePath } from "./app-paths";
import { expectBlockedEmailScripts } from "./browser-diagnostics";
import { collectPageErrors, desktopOnly, expect, phoneOnly, test } from "./fixtures";
import { chatMessageRefused, readAcceptedChatMessages, responseLostAfterAcceptance } from "./local-email-provider.mjs";
import { localE2eEnvironment } from "./local-environment";
import { recordWindow } from "./record-rows";
import { holdServerActions, serverActionIds } from "./server-actions";
import { e2eAppMode } from "./workspace-switching";

test.skip(e2eAppMode() === "self-hosted", "The Inbox is available on Customermates Cloud only");

type Workspace = { companyId: string; userId: string };
type Account = { id: string; externalId: string; provider: "mail" | "whatsapp" };
type Person = { name: string; identifier: string };
type AcceptedMessage = { accountId: string; chatId: string; recipients: string[]; text: string };

const INBOX_ACTIONS = "app/[locale]/(protected)/w/[workspace]/inbox/actions.ts";
const ROBIN: Person = { name: "Robin Example", identifier: "+12025550101" };
const ROBINS_OTHER_NUMBER = "+12025550102";
const KIM: Person = { name: "Kim Example", identifier: "+12025550103" };

async function connectAccount(
  database: Client,
  workspace: Workspace,
  provider: Account["provider"] = "whatsapp",
): Promise<Account> {
  const account = { id: randomUUID(), externalId: `e2e_local_${randomUUID()}`, provider };
  await database.query(
    'INSERT INTO "ConnectedAccount" (id,"companyId","userId","unipileAccountId",provider,status,"hasMessaging","emailAddress","displayName","sentFolderIds","updatedAt") VALUES ($1,$2,$3,$4,$5,\'ok\',true,$6,\'Local Sender\',ARRAY[\'e2e_sent\'],NOW())',
    [
      account.id,
      workspace.companyId,
      workspace.userId,
      account.externalId,
      provider,
      provider === "mail" ? "sender@example.test" : null,
    ],
  );
  return account;
}

/** A conversation in which this person has written the only message so far. */
async function addConversation(database: Client, workspace: Workspace, account: Account, person: Person = ROBIN) {
  const threadId = randomUUID();
  const chatId = `e2e_chat_${randomUUID()}`;
  await database.query(
    'INSERT INTO "MessagingThread" (id,"companyId","connectedAccountId","unipileThreadId",provider,subject,state,"lastMessageAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,\'open\',NOW(),NOW())',
    [
      threadId,
      workspace.companyId,
      account.id,
      chatId,
      account.provider,
      account.provider === "mail" ? "Appointment" : null,
    ],
  );
  await database.query(
    'INSERT INTO "MessagingThreadParticipant" (id,"companyId","messagingThreadId",provider,"providerUserId",identifier,"identityLookupValue","displayName","updatedAt") VALUES ($1,$2,$3,$4,$5,$5,$5,$6,NOW())',
    [randomUUID(), workspace.companyId, threadId, account.provider, person.identifier, person.name],
  );
  await database.query(
    'INSERT INTO "MessagingMessage" (id,"companyId","messagingThreadId","connectedAccountId","unipileMessageId",provider,direction,origin,sender,recipients,"bodyText","sentAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,\'inbound\',\'unipile\',$7,$8,\'When shall we meet?\',NOW(),NOW())',
    [
      randomUUID(),
      workspace.companyId,
      threadId,
      account.id,
      randomUUID(),
      account.provider,
      JSON.stringify({ attendeeId: person.identifier, identifier: person.identifier, displayName: person.name }),
      JSON.stringify({ to: [], cc: [], bcc: [] }),
    ],
  );
  return { threadId, chatId };
}

function acceptedMessages(account: Account) {
  const accepted = readAcceptedChatMessages(localE2eEnvironment().providerDirectory) as AcceptedMessage[];
  return accepted.filter((message) => message.accountId === account.externalId);
}

const acceptedTexts = (account: Account) => acceptedMessages(account).map((message) => message.text);

const onPhone = () => Boolean(test.info().project.use.isMobile);
const press = (target: Locator) => (onPhone() ? target.tap() : target.click());

const conversation = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const replyButton = (page: Page) => page.locator("#inbox-reply-expand");
const sendButton = (page: Page) => page.locator("#inbox-reply-send");
/** The words are a notice when a record sends; an open conversation only says them to a screen reader. */
const messageSent = (page: Page) => page.getByText("Message sent.", { exact: true });
const retryButton = (page: Page) => page.getByRole("button", { name: "Try again", exact: true });

async function pageReady(page: Page) {
  await expect(page.locator("#sidebar-trigger")).toHaveAttribute("aria-disabled", "false");
  await expect(replyButton(page)).toBeVisible();
}

async function openConversation(page: Page, threadId: string) {
  await page.goto(pagePath(page, `/inbox?threadId=${threadId}`));
  await pageReady(page);
}

async function openField(page: Page) {
  await press(replyButton(page));
  const field = page.locator("#inbox-reply-input");
  await expect(field).toBeFocused();
  return field;
}

async function sendShortcut(page: Page) {
  const browser = await page.evaluate(() => ({ platform: navigator.platform, userAgent: navigator.userAgent }));
  return detectKeyboardPlatform(browser) === "mac" ? "Meta+Enter" : "Control+Enter";
}

/** Sends the way people do it: with the keyboard at a desk, with the button on a phone. */
async function send(page: Page) {
  if (onPhone()) await sendButton(page).tap();
  else await page.keyboard.press(await sendShortcut(page));
}

/** Whether nothing lies on the element: it is on top in its middle and along its four sides. */
function isUncovered(target: Locator) {
  return target.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    return [
      [x, y],
      [left + 2, y],
      [right - 2, y],
      [x, top + 2],
      [x, bottom - 2],
    ].every(([pointX, pointY]) => element.contains(document.elementFromPoint(pointX, pointY)));
  });
}

test("takes one chat message after the other in a field that stays open", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  await openConversation(page, threadId);
  const field = await openField(page);
  const texts = ["At nine", "Shall I bring the plans?", "And coffee"];

  for (const text of texts) {
    await page.keyboard.type(text);
    await send(page);
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
  }

  await expect.poll(() => acceptedTexts(account)).toEqual(texts);
  for (const text of texts) await expect(conversation(page).getByText(text, { exact: true })).toBeVisible();
  await expect(messageSent(page)).toBeVisible();
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("sends one chat message when sending is asked for twice", async ({ page, database, workspace }) => {
  desktopOnly("A phone has neither the shortcut nor a double click");
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  await openConversation(page, threadId);
  const shortcut = await sendShortcut(page);
  await openField(page);

  await page.keyboard.type("Sent with the keyboard");
  await page.keyboard.press(shortcut);
  await page.keyboard.press(shortcut);
  await page.keyboard.type("Sent with the button");
  await sendButton(page).dblclick();
  // Messages leave one after the other, so a second copy would have arrived before the last message.
  await page.keyboard.type("Sent at last");
  await page.keyboard.press(shortcut);

  await expect.poll(() => acceptedTexts(account)).toContain("Sent at last");
  expect(acceptedTexts(account)).toEqual(["Sent with the keyboard", "Sent with the button", "Sent at last"]);
  expect(errors).toEqual([]);
});

test("keeps what is typed while a chat message is on its way", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  await openConversation(page, threadId);
  const release = await holdServerActions(page, serverActionIds(INBOX_ACTIONS, "sendChatMessageAction"));
  const field = await openField(page);

  await page.keyboard.type("First message");
  await send(page);
  await expect(field).toHaveValue("");
  await page.keyboard.type("Second message");
  release();

  await expect(messageSent(page)).toBeVisible();
  await expect(field).toHaveValue("Second message");
  await expect(field).toBeFocused();
  expect(acceptedTexts(account)).toEqual(["First message"]);
  await send(page);
  await expect.poll(() => acceptedTexts(account)).toEqual(["First message", "Second message"]);
  expect(errors).toEqual([]);
});

test("keeps the keyboard of a phone open while a chat message is on its way", async ({ page, database, workspace }) => {
  phoneOnly("Only a phone has a keyboard that opens and closes with the field");
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  await openConversation(page, threadId);
  const release = await holdServerActions(page, serverActionIds(INBOX_ACTIONS, "sendChatMessageAction"));
  const field = await openField(page);
  const watched = await field.evaluateHandle((element) => {
    const textarea = element as HTMLTextAreaElement;
    const interruptions: string[] = [];
    textarea.addEventListener("blur", () => interruptions.push("the cursor left the field"));
    new MutationObserver(() => {
      if (textarea.disabled || textarea.readOnly) interruptions.push("the field was locked");
    }).observe(textarea, { attributes: true });
    return { textarea, interruptions };
  });

  await page.keyboard.type("From the phone");
  await send(page);
  await expect(conversation(page).getByText("Sending message", { exact: true })).toBeVisible();
  await expect(field).toHaveValue("");
  release();
  await expect(conversation(page).getByText("Sending message", { exact: true })).toHaveCount(0);
  await expect(messageSent(page)).toBeVisible();

  expect(
    await watched.evaluate(({ textarea, interruptions }) => ({
      sameField: textarea === document.activeElement,
      interruptions,
    })),
  ).toEqual({ sameField: true, interruptions: [] });
  expect(acceptedTexts(account)).toEqual(["From the phone"]);
  expect(errors).toEqual([]);
});

test("puts a chat message that was not sent back into its field and says why", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  await openConversation(page, threadId);
  const field = await openField(page);
  const text = `At nine ${chatMessageRefused}`;

  await page.keyboard.type(text);
  await send(page);

  const notice = page.locator("[data-sonner-toast]").filter({ hasText: "Your message is back in the message field." });
  await expect(notice).toContainText("The provider rejected this request.");
  await expect(field).toHaveValue(text);
  await expect(field).toBeFocused();
  await expect(conversation(page).getByText(text, { exact: true })).toHaveCount(0);
  await expect(retryButton(page)).toHaveCount(0);
  for (const part of [field, sendButton(page)]) await expect.poll(() => isUncovered(part)).toBe(true);
  expect(acceptedTexts(account)).toEqual([]);

  await page.keyboard.type(", or at ten?");
  await expect(field).toHaveValue(`${text}, or at ten?`);
  await field.fill("At ten?");
  await send(page);
  await expect(notice).toHaveCount(0);
  await expect.poll(() => acceptedTexts(account)).toEqual(["At ten?"]);
  expect(errors).toEqual([]);
});

test("does not put a chat message back that may have been sent", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  await openConversation(page, threadId);
  const field = await openField(page);
  const text = `At nine ${responseLostAfterAcceptance}`;

  await page.keyboard.type(text);
  await send(page);

  await expect(
    page.getByText(/^The provider reported an error, but the message may still have gone out\./),
  ).toBeVisible();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(conversation(page).getByText(text, { exact: true })).toBeVisible();
  await expect(retryButton(page)).toHaveCount(0);
  expect(acceptedTexts(account)).toEqual([text]);
  expect(errors).toEqual([]);
});

test("leaves no draft behind when the open field of a chat stays empty", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId } = await addConversation(database, workspace, account);
  const other = await addConversation(database, workspace, account, KIM);
  await openConversation(page, threadId);
  const field = await openField(page);
  await page.keyboard.type("At nine");
  await send(page);
  await expect(messageSent(page)).toBeVisible();
  await expect(field).toHaveValue("");

  await page.reload();
  await pageReady(page);
  await expect(conversation(page).getByText("At nine", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send draft", exact: true })).toHaveCount(0);

  await openField(page);
  if (onPhone()) {
    await page
      .getByRole("navigation", { name: "Breadcrumb", exact: true })
      .getByRole("link", { name: "Inbox", exact: true })
      .click();
    await expect(page).toHaveURL((url) => !url.searchParams.has("threadId"));
  }
  await expect(page.locator(`[data-thread-id="${threadId}"]`)).toContainText("At nine");
  await press(page.locator(`[data-thread-id="${other.threadId}"]`));
  await expect(page).toHaveURL((url) => url.searchParams.get("threadId") === other.threadId);
  await expect(replyButton(page)).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  const drafts = await database.query('SELECT id FROM "MessagingMessage" WHERE "companyId"=$1 AND "isDraft"', [
    workspace.companyId,
  ]);
  expect(drafts.rows).toEqual([]);
  expect(errors).toEqual([]);
});

test("sends the second message of a new chat to the conversation the first one starts", async ({
  page,
  database,
  workspace,
}) => {
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const draft = await postOk(page, "/api/v1/messaging/drafts", {
    connectedAccountId: account.id,
    recipients: [ROBIN.identifier],
    body: "Prepared for later",
  });
  await openConversation(page, draft.messagingThreadId);
  const release = await holdServerActions(page, serverActionIds(INBOX_ACTIONS, "startChatAction"));
  const field = await openField(page);

  for (const text of ["Hello Robin", "Do you have a minute?"]) {
    await page.keyboard.type(text);
    await send(page);
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
  }
  release();

  await expect.poll(() => acceptedMessages(account).length).toBe(2);
  const [first, second] = acceptedMessages(account);
  expect(first).toMatchObject({ recipients: [ROBIN.identifier], text: "Hello Robin" });
  expect(second).toMatchObject({ chatId: first.chatId, recipients: [], text: "Do you have a minute?" });
  const started = await database.query(
    'SELECT id FROM "MessagingThread" WHERE "companyId"=$1 AND "unipileThreadId"=$2',
    [workspace.companyId, first.chatId],
  );
  expect(started.rows).toHaveLength(1);
  await expect(page).toHaveURL((url) => url.searchParams.get("threadId") === started.rows[0].id);
  await expect(conversation(page).getByText("Do you have a minute?", { exact: true })).toBeVisible();
  await expect(field).toBeFocused();
  expect(errors).toEqual([]);
});

test("sends a reply to its own conversation after a message was written from a record", async ({
  page,
  database,
  companyId,
  workspace,
}) => {
  desktopOnly("A record opens over its conversation in the same way on a phone");
  const errors = collectPageErrors(page);
  const account = await connectAccount(database, workspace);
  const { threadId, chatId } = await addConversation(database, workspace, account);
  await createRecord(
    page,
    companyId,
    "contact",
    { firstName: "Robin", lastName: "Example" },
    { identities: [ROBIN.identifier, ROBINS_OTHER_NUMBER].map((value) => ({ provider: "whatsapp", value })) },
  );
  await openConversation(page, threadId);
  await page
    .getByRole("button", { name: "Conversation settings", exact: true })
    .and(page.locator('[data-slot="badge"]'))
    .press("Enter");
  const settings = page.getByRole("dialog", { name: "Conversation settings", exact: true });
  await settings.getByRole("button", { name: `Open record: ${ROBIN.name}`, exact: true }).click();
  const record = recordWindow(page);
  await record
    .locator(`[data-record-channel-key="whatsapp:${ROBINS_OTHER_NUMBER}"]`)
    .getByRole("button", { name: "Compose WhatsApp message", exact: true })
    .click();
  await page.locator("#inbox-reply-input").fill("Written from the record");
  await sendButton(page).click();
  await expect(messageSent(page)).toBeVisible();
  for (const overlay of [record, settings]) {
    await overlay.getByRole("button", { name: "Close", exact: true }).click();
    await expect(overlay).not.toBeVisible();
  }

  await openField(page);
  await page.keyboard.type("Written in the conversation");
  await send(page);

  await expect.poll(() => acceptedMessages(account).length).toBe(2);
  const [fromRecord, reply] = acceptedMessages(account);
  expect(fromRecord).toMatchObject({ recipients: [ROBINS_OTHER_NUMBER], text: "Written from the record" });
  expect(reply).toMatchObject({ chatId, recipients: [], text: "Written in the conversation" });
  expect(errors).toEqual([]);
});

test("closes the reply to an email once and leaves the focus on its button", async ({ page, database, workspace }) => {
  const errors = collectPageErrors(page);
  expectBlockedEmailScripts(page);
  const account = await connectAccount(database, workspace, "mail");
  const { threadId } = await addConversation(database, workspace, account, {
    name: "Robin Example",
    identifier: "robin@example.test",
  });
  await openConversation(page, threadId);
  await press(replyButton(page));
  const reply = page.getByRole("textbox", { name: "Write a reply…", exact: true });
  await press(reply);
  await page.keyboard.type("Nine suits me well");

  await send(page);
  if (!onPhone()) await send(page);

  await expect(page.getByText(/^Message sent\./)).toBeVisible();
  await expect(replyButton(page)).toBeFocused();
  await expect(reply).toHaveCount(0);
  const sent = await database.query(
    'SELECT "bodyText" FROM "MessagingMessage" WHERE "companyId"=$1 AND direction=\'outbound\' AND NOT "isDraft"',
    [workspace.companyId],
  );
  expect(sent.rows).toHaveLength(1);
  expect(errors).toEqual([]);
});
