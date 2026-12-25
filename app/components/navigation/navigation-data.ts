import type { ContactsStep } from "@/ee/agent-chat/agent-chat.schema";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";
import type { AccountState } from "@/features/auth/account-state";
import type { RecordNavigation } from "@/features/records/record-navigation.schema";
import type { SidebarLayout } from "@/features/p13n/sidebar-layout.schema";
import type { KeyboardPreferences } from "@/features/p13n/keyboard-preferences.schema";
import type { WorkspaceSummary } from "@/features/workspace/workspace.schema";
import type { PlanCard } from "./plan-card";

import { isRestrictedAccountState } from "@/features/auth/account-state";

import { trialDaysLeft } from "./plan-subtitle";

export type SetupProgress = {
  contacts: ContactsStep | null;
  agentConnected: boolean | null;
  inboxConnected: boolean | null;
};

type PlanData = {
  subscription: SubscriptionDto | null;
  trialDaysLeft: number | null;
  planCard: PlanCard | null;
};

type NavigationData = PlanData & {
  records: RecordNavigation | null;
  sidebarLayout: SidebarLayout | null;
  keyboardPreferences: KeyboardPreferences | null;
  setupProgress: SetupProgress | null;
  pendingMemberCount: number;
  unreadThreadCount: number;
  channelsNeedingActionCount: number;
  workspaces: WorkspaceSummary[];
};

export type NavigationDataLoaders = {
  records: () => Promise<RecordNavigation>;
  sidebarLayout: () => Promise<SidebarLayout | null>;
  keyboardPreferences: () => Promise<KeyboardPreferences | null>;
  setupProgress: () => Promise<SetupProgress | null>;
  subscription: () => Promise<SubscriptionDto | null>;
  planCard: (subscription: SubscriptionDto | null, trialDaysLeft: number | null) => Promise<PlanCard | null>;
  pendingMemberCount: () => Promise<number>;
  unreadThreadCount: () => Promise<number>;
  channelsNeedingActionCount: () => Promise<number>;
  workspaces: () => Promise<WorkspaceSummary[]>;
};

const EMPTY_NAVIGATION_DATA: NavigationData = {
  records: null,
  sidebarLayout: null,
  keyboardPreferences: null,
  setupProgress: null,
  subscription: null,
  trialDaysLeft: null,
  planCard: null,
  pendingMemberCount: 0,
  unreadThreadCount: 0,
  channelsNeedingActionCount: 0,
  workspaces: [],
};

async function loadPlan(loaders: Pick<NavigationDataLoaders, "subscription" | "planCard">): Promise<PlanData> {
  const subscription = await loaders.subscription();
  const daysLeft = trialDaysLeft(subscription?.trialEndDate ?? null);
  return { subscription, trialDaysLeft: daysLeft, planCard: await loaders.planCard(subscription, daysLeft) };
}

export async function loadNavigationData(
  accountState: AccountState,
  loaders: NavigationDataLoaders,
): Promise<NavigationData> {
  if (isRestrictedAccountState(accountState) && accountState !== "overdueVerification")
    return { ...EMPTY_NAVIGATION_DATA, workspaces: await loaders.workspaces() };
  if (accountState !== "allowed") return { ...EMPTY_NAVIGATION_DATA };

  const [
    plan,
    pendingMemberCount,
    unreadThreadCount,
    channelsNeedingActionCount,
    records,
    sidebarLayout,
    keyboardPreferences,
    setupProgress,
    workspaces,
  ] = await Promise.all([
    loadPlan(loaders),
    loaders.pendingMemberCount(),
    loaders.unreadThreadCount(),
    loaders.channelsNeedingActionCount(),
    loaders.records(),
    loaders.sidebarLayout(),
    loaders.keyboardPreferences(),
    loaders.setupProgress(),
    loaders.workspaces(),
  ]);
  return {
    ...plan,
    records,
    sidebarLayout,
    keyboardPreferences,
    setupProgress,
    pendingMemberCount,
    unreadThreadCount,
    channelsNeedingActionCount,
    workspaces,
  };
}
