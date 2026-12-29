import { beforeEach, describe, expect, it, vi } from "vitest";

const asked = vi.hoisted(() => vi.fn());

vi.mock("@/core/di", async () => {
  const [users, detail, tags] = await Promise.all([
    import("@/ee/operator/get/get-operator-users.interactor"),
    import("@/ee/operator/get/get-operator-user-detail.interactor"),
    import("@/ee/operator/update-operator-workspace-tags.interactor"),
  ]);
  const store = new Proxy({}, { get: () => asked }) as never;

  return {
    getOperatorAccessService: () => ({ authorizeFresh: () => Promise.resolve({ userId: "operator-id" }) }),
    getGetOperatorUsersInteractor: () => new users.GetOperatorUsersInteractor(store, store, store),
    getGetOperatorUserDetailInteractor: () => new detail.GetOperatorUserDetailInteractor(store, store),
    getUpdateOperatorWorkspaceTagsInteractor: () => new tags.UpdateOperatorWorkspaceTagsInteractor(store),
  };
});

import { getOperatorUsersAction } from "../actions";
import { getOperatorUserDetailAction } from "../users/actions";
import { updateOperatorWorkspaceTagsAction } from "../workspaces/actions";

const WORDS = expect.stringMatching(/\w/);

describe("a wrong input to an action of the operator console", () => {
  beforeEach(() => asked.mockClear());

  it("is answered by a list with words and the place", async () => {
    await expect(getOperatorUsersAction({ page: 0 })).resolves.toMatchObject({
      ok: false,
      failure: { kind: "validation", issues: [{ path: ["page"], message: WORDS }] },
    });
    expect(asked).not.toHaveBeenCalled();
  });

  it("is answered by a read with words at the field", async () => {
    await expect(getOperatorUserDetailAction({ userId: "nobody" })).resolves.toMatchObject({
      ok: false,
      error: { properties: { userId: { errors: [WORDS] } } },
    });
    expect(asked).not.toHaveBeenCalled();
  });

  it("is answered by a change with words at the field", async () => {
    await expect(updateOperatorWorkspaceTagsAction({ companyId: "nowhere", tags: [] })).resolves.toMatchObject({
      ok: false,
      error: { properties: { companyId: { errors: [WORDS] } } },
    });
    expect(asked).not.toHaveBeenCalled();
  });
});
