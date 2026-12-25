import { describe, expect, it, vi } from "vitest";

import type { OperatorActor } from "@/core/decorators/operator-context";
import type { BillingUsageLedger } from "../get/get-operator-billing-usage.repo";
import type { WorkspaceMeasurementRow } from "../workspace-measurement";
import type { OperatorReadEvent } from "../operator-read-audit.repo";

const actor: OperatorActor = {
  authUserId: "auth-1",
  userId: "user-1",
  companyId: "company-1",
  email: "operator@example.invalid",
};

vi.mock("@/core/di", () => ({
  getOperatorAccessService: () => ({ authorizeRead: () => Promise.resolve(actor) }),
}));
vi.mock("@/core/validation/zod-error-map-server", () => ({ getZodParseContext: () => Promise.resolve(undefined) }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";
import { interactorFailureStatus } from "@/core/validation/validation.utils";
import { GetOperatorBillingUsageInteractor } from "../get/get-operator-billing-usage.interactor";
import { OPERATOR_AUDIT_ACTION } from "../operator.schema";

const LIVE = "00000000-0000-4000-8000-000000000031";
const DELETED_IN_MONTH = "00000000-0000-4000-8000-000000000032";
const DELETED_BEFORE = "00000000-0000-4000-8000-000000000033";
const CREATED_LATER = "00000000-0000-4000-8000-000000000034";

function workspace(companyId: string, createdAt: string, deletedAt: string | null, workspaceLabel: string) {
  return {
    companyId,
    workspaceLabel,
    ownerEmail: null,
    ownerFirstName: null,
    ownerLanguage: null,
    createdAt: new Date(createdAt),
    deletedAt: deletedAt ? new Date(deletedAt) : null,
    seatsRecordedFrom: null,
    channelsRecordedFrom: null,
    activeSeats: 1,
    connectedChannels: 0,
    subscription: deletedAt
      ? null
      : {
          plan: SubscriptionPlan.enterprise,
          status: SubscriptionStatus.active,
          billing: "manual" as const,
          quantity: null,
          trialEndDate: null,
          currentPeriodEnd: null,
          enterpriseAgentCreditsPerUser: 2000,
          trialEnded: false,
          effectivePlan: "enterprise" as const,
        },
  };
}

const ledger: BillingUsageLedger = {
  recordingStartedAt: null,
  workspaces: [
    workspace(LIVE, "2026-01-01T00:00:00.000Z", null, "b.example.invalid"),
    workspace(DELETED_IN_MONTH, "2026-01-01T00:00:00.000Z", "2026-09-10T00:00:00.000Z", "a.example.invalid"),
    workspace(DELETED_BEFORE, "2026-01-01T00:00:00.000Z", "2026-08-10T00:00:00.000Z", "c.example.invalid"),
    workspace(CREATED_LATER, "2026-10-02T00:00:00.000Z", null, "d.example.invalid"),
  ],
  intervals: [
    {
      companyId: DELETED_IN_MONTH,
      kind: "seat",
      subjectId: "user-1",
      startedAt: new Date("2026-02-01T00:00:00.000Z"),
      endedAt: new Date("2026-09-10T00:00:00.000Z"),
      startExact: true,
      endExact: true,
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@a.example.invalid",
      roleName: "Admin",
      provider: null,
      identifier: null,
    },
  ],
};

function measurement(overrides: Partial<WorkspaceMeasurementRow> = {}): WorkspaceMeasurementRow {
  return {
    signupTemplate: null,
    signupLastPage: null,
    signupCampaign: null,
    teamSize: null,
    agentLastCallAt: null,
    funnelChannelSkippedAt: null,
    funnelInviteSentAt: null,
    funnelInviteAcceptedAt: null,
    funnelPaidAt: null,
    secondSeatAt: null,
    discoveryChoice: null,
    discoveryDetail: null,
    discoveryAnsweredAt: null,
    signupSource: null,
    agentFirstCallAt: null,
    funnelSetupCompletedAt: null,
    funnelAgentConnectedAt: null,
    funnelChannelConnectedAt: null,
    wizardCompletedAt: null,
    setupStepCompletedAt: null,
    savedWizardStep: null,
    setup: null,
    firstConnectedAccountAt: null,
    firstModelChangeAt: null,
    firstRecordCreatedAt: null,
    lastRecordCreatedAt: null,
    lastImportAt: null,
    lastUnrecordedImportAt: null,
    changeInSecondWeekAt: null,
    ...overrides,
  };
}

function interactor(
  readBillingUsageLedgerUnscoped = vi.fn(() => Promise.resolve(ledger)),
  readWorkspaceMeasurementsUnscoped = vi.fn((_workspaces: ReadonlyArray<{ companyId: string; createdAt: Date }>) =>
    Promise.resolve(new Map<string, WorkspaceMeasurementRow>()),
  ),
  recordReadUnscoped = vi.fn((_read: OperatorReadEvent) => Promise.resolve()),
) {
  const countAccountsWithoutWorkspaceUnscoped = vi.fn((_window: { from: Date; before: Date }) =>
    Promise.resolve({ total: 4, confirmed: 3 }),
  );
  return {
    read: readBillingUsageLedgerUnscoped,
    readMeasurements: readWorkspaceMeasurementsUnscoped,
    countAccounts: countAccountsWithoutWorkspaceUnscoped,
    recordRead: recordReadUnscoped,
    interactor: new GetOperatorBillingUsageInteractor(
      { readBillingUsageLedgerUnscoped, readWorkspaceMeasurementsUnscoped, countAccountsWithoutWorkspaceUnscoped },
      { recordReadUnscoped },
    ),
  };
}

describe("GetOperatorBillingUsageInteractor", () => {
  it("records one read event per call with the workspace, the reason and the month", async () => {
    const { interactor: subject, recordRead } = interactor();

    const result = await subject.invoke({ month: "2026-09", companyId: LIVE, reason: "  September invoice  " });

    expect(result.ok).toBe(true);
    expect(recordRead).toHaveBeenCalledTimes(1);
    expect(recordRead).toHaveBeenCalledWith({
      action: OPERATOR_AUDIT_ACTION.billingUsageRead,
      targetCompanyId: LIVE,
      reason: "September invoice",
      metadata: { month: "2026-09" },
    });
  });

  it("records the summary of every workspace as one read event without a workspace", async () => {
    const { interactor: subject, recordRead } = interactor();

    await subject.invoke({ month: "2026-09" });

    expect(recordRead).toHaveBeenCalledTimes(1);
    expect(recordRead.mock.calls[0][0]).toMatchObject({ targetCompanyId: null, reason: undefined });
  });

  it("returns no usage when the read event cannot be written", async () => {
    const { interactor: subject } = interactor(
      undefined,
      undefined,
      vi.fn(() => Promise.reject(new Error("audit store unavailable"))),
    );

    await expect(subject.invoke({ month: "2026-09", companyId: LIVE, reason: "Invoice" })).rejects.toThrow(
      "audit store unavailable",
    );
  });

  it("records nothing when the workspace is not in the ledger", async () => {
    const { interactor: subject, recordRead } = interactor();

    const result = await subject.invoke({ month: "2026-09", companyId: "00000000-0000-4000-8000-000000000099" });

    expect(result.ok).toBe(false);
    expect(recordRead).not.toHaveBeenCalled();
  });

  it("summarizes every workspace that existed in the month, including one deleted during it", async () => {
    const { interactor: subject, read } = interactor();

    const result = await subject.invoke({ month: "2026-09" });

    expect(read).toHaveBeenCalledWith({
      companyId: undefined,
      from: new Date("2026-09-01T00:00:00.000Z"),
      before: new Date("2026-10-01T00:00:00.000Z"),
    });
    if (!result.ok) throw new Error("expected usage");
    expect(result.data.workspaces.map((entry) => entry.companyId)).toEqual([DELETED_IN_MONTH, LIVE]);
    expect(result.data.workspaces[0]).toMatchObject({ seats: { count: 1 }, current: { activeSeats: 0 } });
    expect(result.data.workspaces[0].seats.users).toBeUndefined();
    expect(result.data.monthComplete).toBe(true);
    expect(result.data.workspaces[1].subscription).toMatchObject({ plan: "enterprise", billing: "manual" });
    expect(result.data.subscriptions).toEqual({
      workspaces: 1,
      paying: 1,
      groups: [
        { billing: "manual", plan: "enterprise", status: "active", trialEnded: false, workspaces: 1, activeSeats: 1 },
      ],
    });
  });

  it("adds the signup source and the first-value events of every live workspace, and nothing for a deleted one", async () => {
    const { interactor: subject, readMeasurements } = interactor(
      undefined,
      vi.fn(() =>
        Promise.resolve(
          new Map([
            [
              LIVE,
              measurement({
                signupTemplate: "law-firm-intake",
                signupLastPage: "/en/for/law-firms",
                discoveryChoice: "aiAssistant",
                discoveryAnsweredAt: new Date("2026-01-01T00:05:00.000Z"),
                agentFirstCallAt: new Date("2026-01-02T00:00:00.000Z"),
                funnelSetupCompletedAt: new Date("2026-01-01T01:00:00.000Z"),
                firstModelChangeAt: new Date("2026-01-01T02:00:00.000Z"),
                changeInSecondWeekAt: new Date("2026-01-09T00:00:00.000Z"),
              }),
            ],
          ]),
        ),
      ),
    );

    const result = await subject.invoke({ month: "2026-09" });

    if (!result.ok) throw new Error("expected usage");
    expect(readMeasurements).toHaveBeenCalledWith([expect.objectContaining({ companyId: LIVE })]);
    const [deleted, live] = result.data.workspaces;
    expect(deleted.acquisition).toBeNull();
    expect(deleted.activation).toBeNull();
    expect(live.acquisition).toEqual({
      signupTemplate: "law-firm-intake",
      lastPageBeforeSignup: "/en/for/law-firms",
      campaign: null,
      teamSize: null,
      businessEmail: null,
      company: null,
      discovery: { choice: "aiAssistant", detail: null, answeredAt: new Date("2026-01-01T00:05:00.000Z") },
      consentedSource: null,
    });
    expect(live.activation).toMatchObject({
      firstValue: {
        setupCompletedAt: new Date("2026-01-01T01:00:00.000Z"),
        agentFirstCallAt: new Date("2026-01-02T00:00:00.000Z"),
        firstModelChangeAt: new Date("2026-01-01T02:00:00.000Z"),
        firstRecordCreatedAt: null,
      },
      active: true,
      activeSince: new Date("2026-01-09T00:00:00.000Z"),
      notActiveBecause: null,
    });
  });

  it("follows the workspaces opened in the month up to today and leaves out the older ones", async () => {
    const { interactor: subject, countAccounts } = interactor(
      undefined,
      vi.fn(() =>
        Promise.resolve(
          new Map([
            [
              LIVE,
              measurement({
                setup: {
                  status: "interview",
                  interview: { reachedQuestion: "purpose", followUps: "idle", plan: "idle" },
                  finishedAt: null,
                },
              }),
            ],
          ]),
        ),
      ),
    );

    const opened = await subject.invoke({ month: "2026-01" });
    const later = await subject.invoke({ month: "2026-09" });

    if (!opened.ok || !later.ok) throw new Error("expected usage");
    expect(countAccounts.mock.calls[0]).toEqual([
      { from: new Date("2026-01-01T00:00:00.000Z"), before: new Date("2026-02-01T00:00:00.000Z") },
    ]);
    expect(opened.data.firstSteps).toMatchObject({
      accountsWithoutWorkspace: { total: 4, confirmed: 3 },
      workspacesOpened: 3,
      deletedSince: 2,
    });
    expect(opened.data.firstSteps.standing.filter(({ workspaces }) => workspaces > 0)).toEqual([
      { step: "purpose", workspaces: 1 },
    ]);
    expect(later.data.firstSteps).toMatchObject({ workspacesOpened: 0, deletedSince: 0 });
  });

  it("returns per-user detail for one workspace, even a deleted one", async () => {
    const { interactor: subject, countAccounts } = interactor();

    const result = await subject.invoke({ month: "2026-09", companyId: DELETED_IN_MONTH });

    if (!result.ok) throw new Error("expected usage");
    expect(result.data.firstSteps.accountsWithoutWorkspace).toBeNull();
    expect(countAccounts).not.toHaveBeenCalled();
    expect(result.data.workspaces).toHaveLength(1);
    expect(result.data.workspaces[0].seats.users?.[0]).toMatchObject({
      email: "ada@a.example.invalid",
      roleName: "Admin",
    });
  });

  it("fails with not found for an unknown workspace", async () => {
    const { interactor: subject } = interactor(
      vi.fn(() => Promise.resolve({ workspaces: [], intervals: [], recordingStartedAt: null })),
    );

    const result = await subject.invoke({ month: "2026-09", companyId: "00000000-0000-4000-8000-000000000099" });

    expect(!result.ok && interactorFailureStatus(result.error)).toBe(404);
  });

  it("returns a validation failure for a malformed month without reading the ledger", async () => {
    const { interactor: subject, read } = interactor();

    const result = await subject.invoke({ month: "2026-9" });

    expect(result.ok).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
});
