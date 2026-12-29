import type { CommercialOffer } from "@/core/commercial/plan-catalog";

import { isStripeSubscriptionId } from "./stripe-subscription";

export const LEMON_SQUEEZY_LAST_PROCESSING_DAY = "2027-03-31";

export type MigrationWorkspace = {
  companyId: string;
  workspaceName: string | null;
  plan: string;
  status: string;
  quantity: number | null;
  activeMembers: number;
  subscriptionId: string | null;
  variantId: string | null;
  currentPeriodEnd: Date | null;
  moveAccepted: boolean;
};

export type LemonSqueezyFacts = {
  status: string;
  paymentProcessor: string | null;
  variantId: string | null;
  quantity: number | null;
  renewsAt: Date | null;
  endsAt: Date | null;
  testMode: boolean;
};

export type MigrationAction =
  | "nothing-to-move"
  | "already-on-stripe"
  | "administrator-must-accept"
  | "toolkit-moves-it"
  | "rebind-ready"
  | "customer-must-resubscribe"
  | "ends-before-shutdown"
  | "check-by-hand";

export type MigrationStep = {
  companyId: string;
  workspaceName: string | null;
  subscriptionId: string | null;
  action: MigrationAction;
  customerAction: "none" | "accept-move" | "subscribe-again";
  notes: string[];
};

const MOVE_NOT_ACCEPTED = "no administrator has accepted the move in the app; do not start the toolkit";

const MOVABLE_STATUSES = new Set(["active", "on_trial"]);

function isoDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function migrationStep(input: {
  workspace: MigrationWorkspace;
  provider: LemonSqueezyFacts | null | "unreadable";
  offerOfVariant: (variantId: string) => CommercialOffer | null;
  movedTo: string | null;
}): MigrationStep {
  const { workspace, provider, movedTo } = input;
  const base = {
    companyId: workspace.companyId,
    workspaceName: workspace.workspaceName,
    subscriptionId: workspace.subscriptionId,
  };
  const step = (
    action: MigrationAction,
    notes: string[],
    customerAction: MigrationStep["customerAction"] = "none",
  ) => ({
    ...base,
    action,
    customerAction,
    notes: action === "check-by-hand" && !workspace.moveAccepted ? [...notes, MOVE_NOT_ACCEPTED] : notes,
  });

  if (!workspace.subscriptionId)
    return step("nothing-to-move", [`no provider subscription (status ${workspace.status}, plan ${workspace.plan})`]);
  if (isStripeSubscriptionId(workspace.subscriptionId)) return step("already-on-stripe", []);
  if (movedTo) {
    return step("rebind-ready", [
      `moved to ${movedTo}`,
      ...(workspace.moveAccepted ? [] : ["moved without the acceptance of an administrator"]),
    ]);
  }
  if (provider === "unreadable")
    return step("check-by-hand", ["Lemon Squeezy did not return this subscription; read it in the dashboard"]);
  if (provider === null) return step("check-by-hand", ["Lemon Squeezy has no subscription with this ID"]);

  const notes: string[] = [];
  const offer = provider.variantId ? input.offerOfVariant(provider.variantId) : null;
  if (!offer) notes.push(`variant ${provider.variantId ?? "none"} is not one of the four plan variants`);
  else if (offer.plan !== workspace.plan)
    notes.push(`workspace plan ${workspace.plan}, Lemon Squeezy plan ${offer.plan}`);
  if (provider.quantity !== null && workspace.quantity !== null && provider.quantity !== workspace.quantity)
    notes.push(`seats: workspace ${workspace.quantity}, Lemon Squeezy ${provider.quantity}`);
  if (provider.quantity !== null && provider.quantity !== workspace.activeMembers)
    notes.push(`active members now ${workspace.activeMembers}, billed seats ${provider.quantity}`);
  if (provider.testMode) notes.push("Lemon Squeezy test-mode subscription");

  if (!MOVABLE_STATUSES.has(provider.status)) {
    if (provider.status === "cancelled") {
      const ends = isoDay(provider.endsAt);
      const lapses = ends !== null && ends <= LEMON_SQUEEZY_LAST_PROCESSING_DAY;
      return step(lapses ? "ends-before-shutdown" : "check-by-hand", [
        `cancelled, access ends ${ends ?? "unknown"}`,
        ...(lapses ? [] : ["ends after Lemon Squeezy stops processing; decide whether to honour it in Stripe"]),
        ...notes,
      ]);
    }
    if (provider.status === "past_due") {
      return step("check-by-hand", [
        "payment overdue; the Lemon Squeezy toolkit moves it only after the payment has succeeded",
        ...notes,
      ]);
    }
    if (provider.status === "expired" && workspace.status !== "expired") {
      return step("check-by-hand", [
        `ended at Lemon Squeezy while the workspace is ${workspace.status}; if the toolkit moved it, bind it with the mapping report`,
        ...notes,
      ]);
    }
    return step("nothing-to-move", [`Lemon Squeezy status ${provider.status}`, ...notes]);
  }

  if (provider.paymentProcessor === "paypal") {
    return step(
      "customer-must-resubscribe",
      [
        "paid with PayPal, which the Lemon Squeezy toolkit cannot move",
        `renews ${isoDay(provider.renewsAt) ?? "unknown"}; the last Lemon Squeezy renewal can happen until ${LEMON_SQUEEZY_LAST_PROCESSING_DAY}`,
        ...notes,
      ],
      "subscribe-again",
    );
  }

  if (!workspace.moveAccepted) return step("administrator-must-accept", [MOVE_NOT_ACCEPTED, ...notes], "accept-move");

  return step("toolkit-moves-it", [
    `${provider.status}, card via ${provider.paymentProcessor ?? "unknown processor"}, renews ${isoDay(provider.renewsAt) ?? "unknown"}; billing date and amount are kept`,
    ...notes,
  ]);
}

export function migrationSummary(steps: MigrationStep[]): Record<MigrationAction, number> {
  const summary: Record<MigrationAction, number> = {
    "nothing-to-move": 0,
    "already-on-stripe": 0,
    "administrator-must-accept": 0,
    "toolkit-moves-it": 0,
    "rebind-ready": 0,
    "customer-must-resubscribe": 0,
    "ends-before-shutdown": 0,
    "check-by-hand": 0,
  };
  for (const step of steps) summary[step.action]++;
  return summary;
}

export function toolkitMayStart(summary: Record<MigrationAction, number>): boolean {
  return summary["administrator-must-accept"] === 0 && summary["check-by-hand"] === 0;
}

export function parseMigrationMapping(
  csv: string,
  columns: { lemonSqueezy?: string; stripe?: string } = {},
): Map<string, string> {
  const rows = csv
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => line.split(",").map((cell) => cell.trim().replace(/^"(.*)"$/, "$1")));
  if (rows.length === 0) return new Map();

  const [header, ...body] = rows;
  const columnOf = (name: string | undefined, guess: (index: number) => boolean, label: string) => {
    if (name) {
      const index = header.indexOf(name);
      if (index < 0) throw new Error(`The mapping report has no column ${name}; columns: ${header.join(", ")}`);
      return index;
    }
    const candidates = header.map((_, index) => index).filter(guess);
    if (candidates.length !== 1)
      throw new Error(`Name the ${label} column of the mapping report; columns: ${header.join(", ")}`);
    return candidates[0];
  };
  const values = (index: number) => body.map((row) => row[index] ?? "").filter(Boolean);

  const stripe = columnOf(
    columns.stripe,
    (index) => values(index).length > 0 && values(index).every((value) => isStripeSubscriptionId(value)),
    "Stripe subscription",
  );
  const lemonSqueezy = columnOf(
    columns.lemonSqueezy,
    (index) =>
      /subscription/i.test(header[index]) &&
      values(index).length > 0 &&
      values(index).every((value) => /^[1-9]\d{0,19}$/.test(value)),
    "Lemon Squeezy subscription",
  );

  const mapping = new Map<string, string>();
  for (const row of body) {
    const from = row[lemonSqueezy];
    const to = row[stripe];
    if (from && to && isStripeSubscriptionId(to)) mapping.set(from, to);
  }
  return mapping;
}
