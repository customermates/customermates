import type { RootStore } from "@/core/stores/root.store";

import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  getOperatorUsersAction: vi.fn(),
  getOperatorWorkspacesAction: vi.fn(),
  updateOperatorUserStatusAction: vi.fn(),
  updateOperatorUserPlatformAccessAction: vi.fn(),
  createOperatorUserCreditAdjustmentAction: vi.fn(),
  resetOperatorUserCreditsAction: vi.fn(),
  correctOperatorSubscriptionSnapshotAction: vi.fn(),
  deleteOperatorWorkspaceAction: vi.fn(),
  updateOperatorEnterpriseAllowanceAction: vi.fn(),
  updateOperatorEnterpriseFileStorageAction: vi.fn(),
  updateOperatorSubscriptionTermsAction: vi.fn(),
  updateOperatorWorkspaceTagsAction: vi.fn(),
}));
const { toastZodErrorTree } = vi.hoisted(() => ({ toastZodErrorTree: vi.fn() }));

vi.mock("../actions", () => actions);
vi.mock("../users/actions", () => actions);
vi.mock("../workspaces/actions", () => actions);
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree }));

import { OperatorUsersStore } from "../components/users/operator-users.store";
import { OperatorWorkspacesStore } from "../components/workspaces/operator-workspaces.store";

import { LoadingOverlayStore } from "@/components/shared/loading-overlay.store";

const loadingOverlayStore = new LoadingOverlayStore();
const rootStore = {
  loadingOverlayStore,
  localeStore: { getTranslation: (key: string) => key },
} as unknown as RootStore;

type Update = (data: never) => Promise<boolean>;

const users = new OperatorUsersStore(rootStore);
const workspaces = new OperatorWorkspacesStore(rootStore);

const USER_UPDATES: Array<[keyof typeof actions, Update]> = [
  ["updateOperatorUserStatusAction", users.updateStatus],
  ["updateOperatorUserPlatformAccessAction", users.updatePlatformAccess],
  ["createOperatorUserCreditAdjustmentAction", users.applyCreditCorrection],
  ["resetOperatorUserCreditsAction", users.resetCredits],
];
const WORKSPACE_UPDATES: Array<[keyof typeof actions, Update]> = [
  ["correctOperatorSubscriptionSnapshotAction", workspaces.correctSubscription],
  ["updateOperatorEnterpriseAllowanceAction", workspaces.updateEnterpriseAllowance],
  ["updateOperatorEnterpriseFileStorageAction", workspaces.updateEnterpriseFileStorage],
  ["deleteOperatorWorkspaceAction", workspaces.deleteWorkspace],
  ["updateOperatorSubscriptionTermsAction", workspaces.updateSubscriptionTerms],
  ["updateOperatorWorkspaceTagsAction", workspaces.updateTags],
];

describe.each([
  { list: "users", refresh: "getOperatorUsersAction" as const, updates: USER_UPDATES },
  { list: "workspaces", refresh: "getOperatorWorkspacesAction" as const, updates: WORKSPACE_UPDATES },
])("updates in the operator list of $list", ({ refresh, updates }) => {
  let steps: string[];
  const record = (name: string) => steps.push(`${name}, loading ${loadingOverlayStore.isLoading}`);

  beforeEach(() => {
    steps = [];
    vi.clearAllMocks();
    for (const [name, action] of Object.entries(actions)) {
      action.mockImplementation(() => {
        record(name);
        return Promise.resolve(name.startsWith("getOperator") ? { items: [] } : { ok: true, data: null });
      });
    }
    toastZodErrorTree.mockImplementation(() => record("error shown"));
  });

  it.each(updates)("%s: saves the data, then reads the list again", async (name, update) => {
    const data = { id: "row" } as never;

    await expect(update(data)).resolves.toBe(true);

    expect(actions[name]).toHaveBeenCalledExactlyOnceWith(data);
    expect(steps).toEqual([`${name}, loading true`, `${refresh}, loading true`]);
    expect(loadingOverlayStore.isLoading).toBe(false);
  });

  it.each(updates)("%s: shows the error and leaves the list alone", async (name, update) => {
    const error = { errors: ["refused"] };
    actions[name].mockImplementation(() => {
      record(name);
      return Promise.resolve({ ok: false, error });
    });

    await expect(update({ id: "row" } as never)).resolves.toBe(false);

    expect(toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(error);
    expect(steps).toEqual([`${name}, loading true`, "error shown, loading true"]);
    expect(loadingOverlayStore.isLoading).toBe(false);
  });

  it.each(updates)("%s: passes a failed call on and ends the loading state", async (name, update) => {
    const failure = new Error("offline");
    actions[name].mockRejectedValue(failure);

    await expect(update({ id: "row" } as never)).rejects.toBe(failure);

    expect(steps).toEqual([]);
    expect(loadingOverlayStore.isLoading).toBe(false);
  });
});
