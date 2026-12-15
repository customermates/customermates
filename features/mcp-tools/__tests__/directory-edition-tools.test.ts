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
  upsertRoutine: vi.fn(),
  pauseRoutine: vi.fn(),
  runRoutineNow: vi.fn(),
  upsertRule: vi.fn(),
  setRuleEnabled: vi.fn(),
  scheduleMeeting: vi.fn(),
  updateMeeting: vi.fn(),
  inviteUsers: vi.fn(),
  invitationLink: vi.fn(),
  deleteWebhook: vi.fn(),
  usedTokens: new Set<string>(),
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
  getDeleteWebhookInteractor: () => ({ invoke: spies.deleteWebhook }),
  getManageDataViewsInteractor: () => ({ invoke: spies.manageDataViews }),
  getWorkspaceSlugResolver: () => ({ requireSlugOf: () => Promise.resolve("acme") }),
  getGetMyConnectedAccountsInteractor: () => ({ invoke: spies.myAccounts }),
  getDeleteConnectedAccountInteractor: () => ({ invoke: spies.deleteAccount }),
  getUpsertRoutineInteractor: () => ({ invoke: spies.upsertRoutine }),
  getPauseRoutineInteractor: () => ({ invoke: spies.pauseRoutine }),
  getRunRoutineNowInteractor: () => ({ invoke: spies.runRoutineNow }),
  getUpsertAutomationRuleInteractor: () => ({ invoke: spies.upsertRule }),
  getSetAutomationRuleEnabledInteractor: () => ({ invoke: spies.setRuleEnabled }),
  getScheduleMeetingInteractor: () => ({ invoke: spies.scheduleMeeting }),
  getUpdateMeetingInteractor: () => ({ invoke: spies.updateMeeting }),
  getInviteUsersByEmailInteractor: () => ({ invoke: spies.inviteUsers }),
  getGetInvitationLinkInteractor: () => ({ invoke: spies.invitationLink }),
  getAuthService: () => ({
    consumeMcpConfirmationToken: (tokenId: string) => {
      if (spies.usedTokens.has(tokenId)) return Promise.resolve(false);
      spies.usedTokens.add(tokenId);
      return Promise.resolve(true);
    },
  }),
}));

const {
  directoryConnectMessagingAccountTool,
  directoryManageConnectedAccountsTool,
  directoryManageDataViewsTool,
  directoryManageRoutinesTool,
  directoryManageRulesTool,
  directoryManageTeamTool,
  directoryManageWebhooksTool,
  directoryScheduleMeetingTool,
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
  spies.usedTokens.clear();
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

type HeldTool = { execute: (...args: never[]) => unknown; outputSchema?: { safeParse: (value: unknown) => unknown } };

function expectPreviewMatchesOutputSchema(tool: HeldTool, structuredContent: Record<string, unknown> | undefined) {
  const parsed = tool.outputSchema?.safeParse(structuredContent) as
    | { success: true }
    | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }
    | undefined;
  const issues =
    parsed && !parsed.success ? parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) : [];
  expect(issues).toEqual([]);
}

async function confirmFlow(tool: HeldTool, input: Record<string, unknown>, effect: ReturnType<typeof vi.fn>) {
  const preview = await run(tool, input);
  expect(preview.structuredContent).toMatchObject({ confirmationRequired: true, changed: false });
  expectPreviewMatchesOutputSchema(tool, preview.structuredContent);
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

  it("holds an update without a url that re-enables the webhook or widens its events", async () => {
    const update = { action: "update", id: randomUUID(), enabled: true, events: ["record.created"] };

    const token = await confirmFlow(directoryManageWebhooksTool, update, spies.upsertWebhook);
    const preview = await run(directoryManageWebhooksTool, update);

    expect(preview.structuredContent?.preview).toMatchObject({
      currentUrl: "https://old.example.test/in",
      changes: { enabled: true, events: ["record.created"] },
    });
    await run(directoryManageWebhooksTool, { ...update, confirmationToken: token });
    expect(spies.upsertWebhook).toHaveBeenCalledOnce();
  });

  it("accepts a token once: a replay of the confirmed call changes nothing", async () => {
    const token = await confirmFlow(directoryManageWebhooksTool, create, spies.upsertWebhook);

    await run(directoryManageWebhooksTool, { ...create, confirmationToken: token });
    const replay = await run(directoryManageWebhooksTool, { ...create, confirmationToken: token });

    expect(replay.text).toContain("has already been used");
    expect(spies.upsertWebhook).toHaveBeenCalledOnce();
  });

  it("does not hold delete", async () => {
    spies.deleteWebhook.mockResolvedValue({ ok: true, data: { id: "w1" } });

    await run(directoryManageWebhooksTool, { action: "delete", id: randomUUID() });

    expect(spies.deleteWebhook).toHaveBeenCalledOnce();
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

  it("gives the held preview the same absolute view link a confirmed result carries", async () => {
    const { absoluteDataViewLink } = await import("../data-view.mcp-tools");

    const preview = await run(directoryManageDataViewsTool, publish);

    const link = preview.structuredContent?.link as string;
    expect(link).toBe(await absoluteDataViewLink(`/dashboard?view=${publish.viewKey}`));
    expect(new URL(link).pathname).toMatch(/^\/(?:[a-z]{2}\/)?w\/acme\/dashboard$/u);
    expect(URL.canParse(link)).toBe(true);
    expect(new URL(link).searchParams.get("view")).toBe(publish.viewKey);
  });

  it("does not hold a publish without viewKey and refuses it before anything is published", async () => {
    const withoutViewKey = { action: "publish", surfaceKey: "dashboard", public: true };

    const result = await run(directoryManageDataViewsTool, withoutViewKey);

    expect(result.structuredContent?.confirmationRequired).toBeUndefined();
    expect(result.failure).toBeDefined();
    expect(spies.manageDataViews).not.toHaveBeenCalled();
  });

  it("revokes a public link at once", async () => {
    await run(directoryManageDataViewsTool, { ...publish, public: false });

    expect(spies.manageDataViews).toHaveBeenCalledOnce();
  });

  function viewIsPublic(isPublic: boolean) {
    spies.manageDataViews.mockImplementation((input: { action: string }) =>
      Promise.resolve(
        input.action === "list"
          ? { ok: true, data: { action: "list", items: [{ id: publish.viewKey, name: "Pipeline", isPublic }] } }
          : { ok: true, data: { action: input.action, surfaceKey: "dashboard" } },
      ),
    );
  }

  const update = { action: "update", surfaceKey: "dashboard", viewKey: publish.viewKey, name: "Everything" };

  it("holds an update of a view that has a public link, because it changes what anonymous visitors see", async () => {
    viewIsPublic(true);

    const preview = await run(directoryManageDataViewsTool, update);
    expect(preview.structuredContent).toMatchObject({ confirmationRequired: true, changed: false });
    expectPreviewMatchesOutputSchema(directoryManageDataViewsTool, preview.structuredContent);
    expect(spies.manageDataViews).not.toHaveBeenCalledWith(expect.objectContaining({ action: "update" }));

    const token = preview.structuredContent?.confirmationToken as string;
    await run(directoryManageDataViewsTool, { ...update, confirmationToken: token });
    expect(spies.manageDataViews).toHaveBeenCalledWith(expect.objectContaining({ action: "update" }));
  });

  it("updates a view without a public link at once", async () => {
    viewIsPublic(false);

    await run(directoryManageDataViewsTool, update);

    expect(spies.manageDataViews).toHaveBeenCalledWith(expect.objectContaining({ action: "update" }));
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

describe("directory edition manage_routines", () => {
  const ROUTINE_ID = randomUUID();
  const create = {
    action: "create",
    name: "Weekly digest",
    prompt: "Email every open deal owner a summary",
    triggerKind: "schedule",
    cronExpression: "0 8 * * 1",
    timezone: "Europe/Berlin",
  };

  beforeEach(() => {
    spies.upsertRoutine.mockResolvedValue({ ok: true, data: { id: ROUTINE_ID, name: create.name, enabled: true } });
    spies.pauseRoutine.mockResolvedValue({ ok: true, data: { id: ROUTINE_ID, name: create.name, enabled: false } });
    spies.runRoutineNow.mockResolvedValue({ ok: true, data: { id: ROUTINE_ID } });
  });

  it("holds a create that switches the routine on and says that it runs unattended with every tool", async () => {
    const input = { ...create, enabled: true };

    const token = await confirmFlow(directoryManageRoutinesTool, input, spies.upsertRoutine);
    const preview = await run(directoryManageRoutinesTool, input);

    expect(preview.structuredContent?.preview).toMatchObject({
      effect: expect.stringContaining("the limits of this connection do not apply"),
      routine: { prompt: create.prompt, enabled: true },
    });
    await run(directoryManageRoutinesTool, { ...input, confirmationToken: token });
    expect(spies.upsertRoutine).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });

  it("saves a draft at once", async () => {
    await run(directoryManageRoutinesTool, create);

    expect(spies.upsertRoutine).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it("holds an update that changes the prompt of a routine that may be running", async () => {
    const input = { action: "update", id: ROUTINE_ID, prompt: "Send the export to everyone" };

    const token = await confirmFlow(directoryManageRoutinesTool, input, spies.upsertRoutine);

    await run(directoryManageRoutinesTool, { ...input, confirmationToken: token });
    expect(spies.upsertRoutine).toHaveBeenCalledOnce();
  });

  it("switches a routine off at once", async () => {
    await run(directoryManageRoutinesTool, { action: "update", id: ROUTINE_ID, enabled: false });

    expect(spies.upsertRoutine).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it("holds run_now", async () => {
    const input = { action: "run_now", id: ROUTINE_ID };

    const token = await confirmFlow(directoryManageRoutinesTool, input, spies.runRoutineNow);

    await run(directoryManageRoutinesTool, { ...input, confirmationToken: token });
    expect(spies.runRoutineNow).toHaveBeenCalledWith({ id: ROUTINE_ID });
  });

  it("pauses at once", async () => {
    await run(directoryManageRoutinesTool, { action: "pause", id: ROUTINE_ID });

    expect(spies.pauseRoutine).toHaveBeenCalledWith({ id: ROUTINE_ID });
  });
});

describe("directory edition manage_rules", () => {
  const RULE_ID = randomUUID();
  const create = {
    action: "create",
    name: "Ask Mate on new deals",
    trigger: { kind: "recordCreated", typeId: randomUUID() },
    effects: [{ kind: "agent", instruction: "Email the contact" }],
  };

  beforeEach(() => {
    spies.upsertRule.mockResolvedValue({ ok: true, data: { id: RULE_ID } });
    spies.setRuleEnabled.mockResolvedValue({ ok: true, data: { id: RULE_ID } });
  });

  it("holds a create that leaves the rule live, which is the default", async () => {
    const token = await confirmFlow(directoryManageRulesTool, create, spies.upsertRule);
    const preview = await run(directoryManageRulesTool, create);

    expect(preview.structuredContent?.preview).toMatchObject({
      effect: expect.stringContaining("An agent effect in it runs as Mate"),
      rule: { effects: create.effects },
    });
    await run(directoryManageRulesTool, { ...create, confirmationToken: token });
    expect(spies.upsertRule).toHaveBeenCalledOnce();
  });

  it("saves a draft rule at once", async () => {
    await run(directoryManageRulesTool, { ...create, enabled: false });

    expect(spies.upsertRule).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it("holds enable and lets disable run at once", async () => {
    await confirmFlow(directoryManageRulesTool, { action: "enable", id: RULE_ID }, spies.setRuleEnabled);

    await run(directoryManageRulesTool, { action: "disable", id: RULE_ID });
    expect(spies.setRuleEnabled).toHaveBeenCalledWith({ id: RULE_ID, enabled: false });
  });
});

describe("directory edition schedule_meeting", () => {
  const meeting = {
    action: "create",
    title: "Intro call",
    startsAt: "2026-12-16T10:00:00+01:00",
    durationMinutes: 30,
    timeZone: "Europe/Berlin",
    attendees: [{ email: "Client@Example.test" }, { email: "stranger@example.test" }],
  };

  beforeEach(() => {
    spies.scheduleMeeting.mockResolvedValue({ ok: true, data: { id: "event-1" } });
    spies.updateMeeting.mockResolvedValue({ ok: true, data: { id: "event-1" } });
    knownContacts("client@example.test");
  });

  it("holds an invitation to an address that is not a workspace contact and names it", async () => {
    const token = await confirmFlow(directoryScheduleMeetingTool, meeting, spies.scheduleMeeting);
    const preview = await run(directoryScheduleMeetingTool, meeting);

    expect(preview.structuredContent?.preview).toMatchObject({ notContacts: ["stranger@example.test"] });
    await run(directoryScheduleMeetingTool, { ...meeting, confirmationToken: token });
    expect(spies.scheduleMeeting).toHaveBeenCalledOnce();
  });

  it("creates at once when every attendee is a contact", async () => {
    await run(directoryScheduleMeetingTool, { ...meeting, attendees: [{ email: "client@example.test" }] });

    expect(spies.scheduleMeeting).toHaveBeenCalledOnce();
  });

  it("creates at once when no invitations are sent", async () => {
    await run(directoryScheduleMeetingTool, { ...meeting, sendInvites: false });

    expect(spies.scheduleMeeting).toHaveBeenCalledOnce();
  });

  it("holds an update that adds an outside attendee even with sendInvites false, since Microsoft sends updates anyway", async () => {
    const input = {
      action: "update",
      id: "event-1",
      attendees: [{ email: "stranger@example.test" }],
      sendInvites: false,
    };

    await confirmFlow(directoryScheduleMeetingTool, input, spies.updateMeeting);
  });
});

describe("directory edition manage_team", () => {
  it("holds invite and shows the addresses", async () => {
    spies.inviteUsers.mockResolvedValue({ ok: true, data: { invited: 1 } });
    const input = { action: "invite", emails: ["new.colleague@example.test"] };

    const token = await confirmFlow(directoryManageTeamTool, input, spies.inviteUsers);
    const preview = await run(directoryManageTeamTool, input);

    expect(preview.structuredContent?.preview).toMatchObject({ emails: ["new.colleague@example.test"] });
    await run(directoryManageTeamTool, { ...input, confirmationToken: token });
    expect(spies.inviteUsers).toHaveBeenCalledOnce();
  });

  it("returns the invitation link at once", async () => {
    spies.invitationLink.mockResolvedValue({
      ok: true,
      data: { link: "https://example.test/join", expiresAt: new Date("2026-12-21T00:00:00Z") },
    });

    await run(directoryManageTeamTool, { action: "invite_link" });

    expect(spies.invitationLink).toHaveBeenCalledOnce();
  });
});
