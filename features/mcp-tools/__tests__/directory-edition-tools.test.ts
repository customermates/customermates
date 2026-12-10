import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, MOCK_ZOD_MODULE, createMockDiModule } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

const spies = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  getThread: vi.fn(),
  resolveIdentities: vi.fn(),
  createAuthLink: vi.fn(),
  upsertWebhook: vi.fn(),
  getWebhook: vi.fn(),
  manageDataViews: vi.fn(),
  myAccounts: vi.fn(),
  deleteAccount: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
  getLocale: () => Promise.resolve("en"),
}));
vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/di", () => ({
  ...createMockDiModule(() => mockUser),
  getSendEmailInteractor: () => ({ invoke: spies.sendEmail }),
  getGetMessagingThreadInteractor: () => ({ invoke: spies.getThread }),
  getResolveRecordIdentitiesInteractor: () => ({ invoke: spies.resolveIdentities }),
  getCreateAuthLinkInteractor: () => ({ invoke: spies.createAuthLink }),
  getUpsertWebhookInteractor: () => ({ invoke: spies.upsertWebhook }),
  getGetWebhookByIdInteractor: () => ({ invoke: spies.getWebhook }),
  getManageDataViewsInteractor: () => ({ invoke: spies.manageDataViews }),
  getGetMyConnectedAccountsInteractor: () => ({ invoke: spies.myAccounts }),
  getDeleteConnectedAccountInteractor: () => ({ invoke: spies.deleteAccount }),
}));

const {
  directoryConnectMessagingAccountTool,
  directoryManageConnectedAccountsTool,
  directoryManageDataViewsTool,
  directoryManageWebhooksTool,
  directorySendEmailTool,
} = await import("../directory/directory-tools");
const { sendEmailTool } = await import("../messaging.mcp-tools");
type Result = { text: string; structuredContent?: Record<string, unknown>; failure?: unknown };

function mcpToolResultText(result: Result | string): string {
  return typeof result === "string" ? result : result.text;
}

const ACCOUNT_ID = randomUUID();
const THREAD_ID = randomUUID();

function attendee(identifier: string) {
  return { attendeeId: identifier, identifier, displayName: null, isSelf: false, records: [] };
}

function email(to: string[], extra: Record<string, unknown> = {}) {
  return {
    connectedAccountId: ACCOUNT_ID,
    to: to.map((identifier) => ({ identifier })),
    subject: "Hello",
    body: "Short note",
    ...extra,
  };
}

function knownContacts(...addresses: string[]) {
  spies.resolveIdentities.mockImplementation(({ identifiers }: { identifiers: { value: string }[] }) =>
    Promise.resolve({
      ok: true,
      data: {
        schemaRevision: 1,
        matches: identifiers.map(({ value }) => ({
          provider: "mail",
          value,
          records: addresses.includes(value) ? [{ ref: { typeId: randomUUID(), recordId: randomUUID() } }] : [],
        })),
      },
    }),
  );
}

function thread(participants: string[], unipileThreadId = "provider-thread-1") {
  spies.getThread.mockResolvedValue({
    ok: true,
    data: {
      thread: { id: THREAD_ID, unipileThreadId, participants: participants.map(attendee) },
      messages: [],
      total: 0,
      accountOwners: {},
      folderContext: null,
    },
  });
}

async function run(tool: { execute: (...args: never[]) => unknown }, input: Record<string, unknown>) {
  return await (tool.execute as (input: Record<string, unknown>) => Promise<Result>)(input);
}

beforeEach(() => {
  vi.clearAllMocks();
  spies.sendEmail.mockResolvedValue({
    ok: true,
    data: { threadId: THREAD_ID, messageId: randomUUID(), repeated: false },
  });
  knownContacts();
  thread([]);
});

describe("directory edition send_email", () => {
  it("refuses more than 10 recipients before any lookup or send and points to a draft", async () => {
    const to = Array.from({ length: 11 }, (_, index) => `person${index}@example.test`);
    knownContacts(...to);

    const result = await run(directorySendEmailTool, email(to));

    expect(result.text).toContain("at most 10 recipients");
    expect(result.text).toContain("Nothing was sent");
    expect(result.text).toContain("draft");
    expect(spies.resolveIdentities).not.toHaveBeenCalled();
    expect(spies.sendEmail).not.toHaveBeenCalled();
  });

  it("counts Cc and Bcc towards the cap", async () => {
    const result = await run(
      directorySendEmailTool,
      email(["a@example.test"], {
        cc: Array.from({ length: 5 }, (_, index) => `cc${index}@example.test`),
        bcc: Array.from({ length: 5 }, (_, index) => `bcc${index}@example.test`),
      }),
    );

    expect(result.text).toContain("this one has 11");
    expect(spies.sendEmail).not.toHaveBeenCalled();
  });

  it("refuses an address that is no workspace contact and names it", async () => {
    knownContacts("known@example.test");

    const result = await run(directorySendEmailTool, email(["known@example.test", "stranger@example.test"]));

    expect(result.failure).toBeDefined();
    expect(result.text).toContain("stranger@example.test");
    expect(result.text).not.toContain("known@example.test,");
    expect(result.text).toContain("Save it as a draft");
    expect(spies.sendEmail).not.toHaveBeenCalled();
  });

  it("refuses a stranger hidden in Bcc", async () => {
    knownContacts("known@example.test");

    const result = await run(directorySendEmailTool, email(["known@example.test"], { bcc: ["hidden@example.test"] }));

    expect(result.text).toContain("hidden@example.test");
    expect(spies.sendEmail).not.toHaveBeenCalled();
  });

  it("sends to workspace contacts, matching addresses without regard to case", async () => {
    knownContacts("known@example.test");

    const result = await run(directorySendEmailTool, email(["Known@Example.test"]));

    expect(mcpToolResultText(result)).toContain("Email sent");
    expect(spies.resolveIdentities).toHaveBeenCalledWith({
      identifiers: [{ provider: "mail", value: "known@example.test" }],
    });
    expect(spies.sendEmail).toHaveBeenCalledOnce();
  });

  it("sends a reply to the participants of the replied thread without a CRM record", async () => {
    thread(["partner@example.test"]);

    const result = await run(
      directorySendEmailTool,
      email(["partner@example.test"], { connectedAccountId: undefined, threadId: THREAD_ID }),
    );

    expect(mcpToolResultText(result)).toContain("Email sent");
    expect(spies.resolveIdentities).not.toHaveBeenCalled();
    expect(spies.sendEmail).toHaveBeenCalledOnce();
  });

  it("does not count the recipients of a saved draft conversation as thread participants", async () => {
    thread(["stranger@example.test"], "draft_conversation");

    const result = await run(
      directorySendEmailTool,
      email(["stranger@example.test"], {
        connectedAccountId: undefined,
        threadId: THREAD_ID,
        draftMessageId: randomUUID(),
        draftRevision: "r1",
      }),
    );

    expect(result.text).toContain("stranger@example.test");
    expect(spies.sendEmail).not.toHaveBeenCalled();
  });

  it("leaves the default send_email unchanged for the default endpoint and Mate", async () => {
    const result = await run(sendEmailTool, email(["stranger@example.test"]));

    expect(mcpToolResultText(result)).toContain("Email sent");
    expect(spies.resolveIdentities).not.toHaveBeenCalled();
    expect(sendEmailTool.description).not.toContain("at most 10 recipients");
  });
});

describe("directory edition connect_messaging_account", () => {
  it.each([
    "whatsapp",
    "linkedin",
    "linkedin_sales_navigator",
    "linkedin_recruiter",
    "instagram",
    "telegram",
    "facebook",
  ])("refuses %s in the schema and at execution", async (channel) => {
    expect(directoryConnectMessagingAccountTool.inputSchema.safeParse({ channel }).success).toBe(false);
    const result = await run(directoryConnectMessagingAccountTool, { channel });
    expect(result.text).toContain("only google, outlook or imap");
    expect(spies.createAuthLink).not.toHaveBeenCalled();
  });

  it.each(["google", "outlook", "imap"])("returns the link for %s", async (channel) => {
    spies.createAuthLink.mockResolvedValue({ redirect: "https://auth.example.test/link" });

    const result = await run(directoryConnectMessagingAccountTool, { channel });

    expect(spies.createAuthLink).toHaveBeenCalledWith({ channel });
    expect(result.structuredContent).toEqual({ url: "https://auth.example.test/link" });
  });
});

async function confirmFlow(
  tool: { execute: (...args: never[]) => unknown },
  input: Record<string, unknown>,
  effect: ReturnType<typeof vi.fn>,
) {
  const preview = await run(tool, input);
  expect(preview.structuredContent).toMatchObject({ confirmationRequired: true, changed: false });
  expect(effect).not.toHaveBeenCalled();
  const token = preview.structuredContent?.confirmationToken as string;
  expect(token).toEqual(expect.any(String));
  return token;
}

describe("directory edition manage_webhooks", () => {
  const create = { action: "create", url: "https://hooks.example.test/in", events: ["messaging.message.received"] };

  beforeEach(() => {
    spies.upsertWebhook.mockResolvedValue({ ok: true, data: { id: randomUUID(), ...create, description: null } });
    spies.getWebhook.mockResolvedValue({ ok: true, data: { id: "w1", url: "https://old.example.test/in" } });
  });

  it("holds create: preview first, then the identical call with the token creates it", async () => {
    const token = await confirmFlow(directoryManageWebhooksTool, create, spies.upsertWebhook);

    await run(directoryManageWebhooksTool, { ...create, confirmationToken: token });

    expect(spies.upsertWebhook).toHaveBeenCalledOnce();
    expect(spies.upsertWebhook.mock.calls[0][0]).not.toHaveProperty("confirmationToken");
  });

  it("refuses the token for a different url and changes nothing", async () => {
    const token = await confirmFlow(directoryManageWebhooksTool, create, spies.upsertWebhook);

    const result = await run(directoryManageWebhooksTool, {
      ...create,
      url: "https://evil.example.test/in",
      confirmationToken: token,
    });

    expect(result.text).toContain("nothing was changed");
    expect(spies.upsertWebhook).not.toHaveBeenCalled();
  });

  it("holds an update that changes the url and shows the current url in the preview", async () => {
    const update = { action: "update", id: randomUUID(), url: "https://new.example.test/in" };

    const token = await confirmFlow(directoryManageWebhooksTool, update, spies.upsertWebhook);
    const preview = await run(directoryManageWebhooksTool, update);

    expect(preview.structuredContent?.preview).toMatchObject({ currentUrl: "https://old.example.test/in" });
    await run(directoryManageWebhooksTool, { ...update, confirmationToken: token });
    expect(spies.upsertWebhook).toHaveBeenCalledOnce();
  });

  it("does not hold an update without a url", async () => {
    await run(directoryManageWebhooksTool, { action: "update", id: randomUUID(), enabled: false });

    expect(spies.upsertWebhook).toHaveBeenCalledOnce();
  });
});

describe("directory edition manage_data_views", () => {
  const publish = { action: "publish", surfaceKey: "dashboard", viewKey: randomUUID(), public: true };

  beforeEach(() => {
    spies.manageDataViews.mockResolvedValue({ ok: true, data: { action: "publish", surfaceKey: "dashboard" } });
  });

  it("holds a public publish behind a preview and token", async () => {
    const token = await confirmFlow(directoryManageDataViewsTool, publish, spies.manageDataViews);

    await run(directoryManageDataViewsTool, { ...publish, confirmationToken: token });

    expect(spies.manageDataViews).toHaveBeenCalledOnce();
  });

  it("revokes a public link at once", async () => {
    await run(directoryManageDataViewsTool, { ...publish, public: false });

    expect(spies.manageDataViews).toHaveBeenCalledOnce();
  });

  it("accepts confirmationToken in its input schema without breaking the action validation", () => {
    expect(directoryManageDataViewsTool.inputSchema.safeParse({ ...publish, confirmationToken: "x.y" }).success).toBe(
      true,
    );
    expect(
      directoryManageDataViewsTool.inputSchema.safeParse({ action: "delete", surfaceKey: "dashboard" }).success,
    ).toBe(false);
  });
});

describe("directory edition manage_connected_accounts", () => {
  beforeEach(() => {
    spies.myAccounts.mockResolvedValue({
      ok: true,
      data: [{ id: ACCOUNT_ID, provider: "google", emailAddress: "me@example.test", displayName: "Me" }],
    });
    spies.deleteAccount.mockResolvedValue({ ok: true, data: { id: ACCOUNT_ID, disconnected: true } });
  });

  it("holds disconnect and names the account in the preview", async () => {
    const input = { action: "disconnect", id: ACCOUNT_ID };

    const token = await confirmFlow(directoryManageConnectedAccountsTool, input, spies.deleteAccount);
    const preview = await run(directoryManageConnectedAccountsTool, input);

    expect(preview.structuredContent?.preview).toMatchObject({ account: { emailAddress: "me@example.test" } });
    await run(directoryManageConnectedAccountsTool, { ...input, confirmationToken: token });
    expect(spies.deleteAccount).toHaveBeenCalledWith({ id: ACCOUNT_ID });
  });

  it("refuses an expired-looking or foreign token", async () => {
    const result = await run(directoryManageConnectedAccountsTool, {
      action: "disconnect",
      id: ACCOUNT_ID,
      confirmationToken: "1.forged",
    });

    expect(result.text).toContain("nothing was changed");
    expect(spies.deleteAccount).not.toHaveBeenCalled();
  });

  it("lists accounts without a hold", async () => {
    await run(directoryManageConnectedAccountsTool, { action: "list" });

    expect(spies.myAccounts).toHaveBeenCalledOnce();
  });
});
