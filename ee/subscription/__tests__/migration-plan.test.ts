import { describe, expect, it } from "vitest";

import { PLAN_CATALOG } from "@/core/commercial/plan-catalog";

import {
  migrationStep,
  migrationSummary,
  parseMigrationMapping,
  toolkitMayStart,
  type LemonSqueezyFacts,
} from "../migration-plan";

const VARIANTS = { "910001": PLAN_CATALOG.starter.offers.monthly, "910003": PLAN_CATALOG.business.offers.monthly };
const offerOfVariant = (id: string) => VARIANTS[id as keyof typeof VARIANTS] ?? null;

const workspace = {
  companyId: "company-1",
  workspaceName: "Bergmann",
  plan: "business",
  status: "active",
  quantity: 3,
  activeMembers: 3,
  subscriptionId: "7001",
  variantId: "910003",
  currentPeriodEnd: new Date("2027-02-10T00:00:00Z"),
  moveAccepted: true,
};

const card: LemonSqueezyFacts = {
  status: "active",
  paymentProcessor: "stripe",
  variantId: "910003",
  quantity: 3,
  renewsAt: new Date("2027-02-10T00:00:00Z"),
  endsAt: null,
  testMode: false,
};

function step(overrides: {
  workspace?: object;
  provider?: Partial<LemonSqueezyFacts> | null | "unreadable";
  movedTo?: string;
}) {
  const provider =
    overrides.provider === null || overrides.provider === "unreadable"
      ? overrides.provider
      : { ...card, ...overrides.provider };
  return migrationStep({
    workspace: { ...workspace, ...overrides.workspace },
    provider,
    offerOfVariant,
    movedTo: overrides.movedTo ?? null,
  });
}

describe("migration dry run", () => {
  it("lets the toolkit move a card subscription with its billing date and asks nothing of the customer", () => {
    expect(step({})).toMatchObject({ action: "toolkit-moves-it", customerAction: "none" });
    expect(step({}).notes[0]).toContain("renews 2027-02-10");
  });

  it("holds a subscription back until an administrator has accepted the move", () => {
    expect(step({ workspace: { moveAccepted: false } })).toMatchObject({
      action: "administrator-must-accept",
      customerAction: "accept-move",
    });
    expect(step({ workspace: { moveAccepted: false }, provider: "unreadable" })).toMatchObject({
      action: "check-by-hand",
      notes: [expect.any(String), expect.stringContaining("no administrator has accepted the move")],
    });
    expect(step({ workspace: { moveAccepted: false }, movedTo: "sub_moved" })).toMatchObject({
      action: "rebind-ready",
      notes: ["moved to sub_moved", "moved without the acceptance of an administrator"],
    });
  });

  it("marks PayPal subscribers as the ones who must subscribe again", () => {
    expect(step({ provider: { paymentProcessor: "paypal" } })).toMatchObject({
      action: "customer-must-resubscribe",
      customerAction: "subscribe-again",
    });
  });

  it("is ready to rebind a subscription the mapping report lists", () => {
    expect(step({ movedTo: "sub_moved" })).toMatchObject({ action: "rebind-ready", notes: ["moved to sub_moved"] });
  });

  it.each([{ status: "expired" }, null, "unreadable" as const])(
    "still binds a moved subscription when Lemon Squeezy answers %j for the old one",
    (provider) => {
      expect(step({ movedTo: "sub_moved", provider })).toMatchObject({
        action: "rebind-ready",
        notes: ["moved to sub_moved"],
      });
    },
  );

  it("asks for a look when a subscription ended while its workspace still runs on it", () => {
    const ended = step({ provider: { status: "expired" } });

    expect(ended.action).toBe("check-by-hand");
    expect(ended.notes[0]).toContain("ended at Lemon Squeezy while the workspace is active");
  });

  it("holds an overdue subscription back until its payment has succeeded", () => {
    const overdue = step({ provider: { status: "past_due" } });

    expect(overdue.action).toBe("check-by-hand");
    expect(overdue.notes[0]).toContain("payment overdue");
  });

  it("lets a cancelled subscription lapse when it ends before Lemon Squeezy stops", () => {
    expect(step({ provider: { status: "cancelled", endsAt: new Date("2027-02-01T00:00:00Z") } }).action).toBe(
      "ends-before-shutdown",
    );
    expect(step({ provider: { status: "cancelled", endsAt: new Date("2027-05-01T00:00:00Z") } }).action).toBe(
      "check-by-hand",
    );
  });

  it("flags differences between the workspace and Lemon Squeezy", () => {
    const notes = step({ provider: { variantId: "910001", quantity: 4 } }).notes;

    expect(notes).toContain("workspace plan business, Lemon Squeezy plan starter");
    expect(notes).toContain("seats: workspace 3, Lemon Squeezy 4");
  });

  it.each([
    [{ workspace: { subscriptionId: null } }, "nothing-to-move"],
    [{ workspace: { subscriptionId: "sub_done" } }, "already-on-stripe"],
    [{ provider: null }, "check-by-hand"],
    [{ provider: "unreadable" as const }, "check-by-hand"],
    [{ workspace: { status: "expired" }, provider: { status: "expired" } }, "nothing-to-move"],
  ])("classifies %j as %s", (overrides, action) => {
    expect(step(overrides).action).toBe(action);
  });

  it("lets the toolkit start only when nobody must accept and nothing is left to check by hand", () => {
    const summary = migrationSummary([step({})]);

    expect(toolkitMayStart(summary)).toBe(true);
    expect(toolkitMayStart({ ...summary, "administrator-must-accept": 1 })).toBe(false);
    expect(toolkitMayStart({ ...summary, "check-by-hand": 1 })).toBe(false);
  });

  it("counts every action", () => {
    expect(migrationSummary([step({}), step({ movedTo: "sub_x" })])).toMatchObject({
      "toolkit-moves-it": 1,
      "rebind-ready": 1,
      "customer-must-resubscribe": 0,
    });
  });
});

describe("migration mapping report", () => {
  it("finds the Lemon Squeezy and Stripe subscription columns by their values", () => {
    const csv = [
      "ls_customer_id,ls_subscription_id,stripe_customer_id,stripe_subscription_id",
      "11,7001,cus_1,sub_A1",
      '12,"7002",cus_2,sub_B2',
    ].join("\n");

    expect(parseMigrationMapping(csv)).toEqual(
      new Map([
        ["7001", "sub_A1"],
        ["7002", "sub_B2"],
      ]),
    );
  });

  it("asks for the column names when the columns are ambiguous", () => {
    const csv = ["subscription_a,subscription_b,stripe", "7001,7002,sub_A1"].join("\n");

    expect(() => parseMigrationMapping(csv)).toThrow(/Name the Lemon Squeezy subscription column/);
    expect(parseMigrationMapping(csv, { lemonSqueezy: "subscription_b" })).toEqual(new Map([["7002", "sub_A1"]]));
  });
});
