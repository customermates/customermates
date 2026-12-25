import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OperatorActor } from "@/core/decorators/operator-context";
import type { OperatorRepo } from "../operator.repo";

import messages from "@/i18n/locales/en.json";

const actor: OperatorActor = {
  authUserId: "auth-1",
  userId: "user-1",
  companyId: "company-1",
  email: "operator@example.invalid",
};

vi.mock("next-intl/server", () => ({
  getTranslations: (namespace?: string) =>
    Promise.resolve(createTranslator({ locale: "en", messages, namespace: namespace as never })),
}));
vi.mock("@/core/di", () => ({
  getOperatorAccessService: () => ({ authorizeFresh: () => Promise.resolve(actor) }),
}));
vi.mock("@/core/decorators/validate-output.decorator", () => ({ ValidateOutput: () => () => undefined }));

import { UpdateOperatorUserStatusInteractor } from "../update-operator-user-status.interactor";

const MEMBER = "00000000-0000-4000-8000-000000000003";
const welcomeEmail = { dispatch: vi.fn() };
const releaseOwnerRoutines = { invoke: vi.fn(() => Promise.resolve()) };

function interactorAnswering(result: unknown) {
  return new UpdateOperatorUserStatusInteractor(
    { updateUserStatusUnscoped: () => Promise.resolve(result) } as unknown as OperatorRepo,
    releaseOwnerRoutines as never,
    welcomeEmail,
  );
}

describe("UpdateOperatorUserStatusInteractor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("welcomes a member the operator lets in", async () => {
    await interactorAnswering({ status: "active", companyId: "company-2" }).invoke({
      userId: MEMBER,
      status: "active",
    });

    expect(welcomeEmail.dispatch).toHaveBeenCalledExactlyOnceWith(MEMBER);
    expect(releaseOwnerRoutines.invoke).not.toHaveBeenCalled();
  });

  it.each([{ status: "inactive", companyId: "company-2" }, "conflict"])(
    "sends no welcome when the member did not become active: %j",
    async (result) => {
      await interactorAnswering(result).invoke({ userId: MEMBER, status: "inactive" });

      expect(welcomeEmail.dispatch).not.toHaveBeenCalled();
    },
  );
});
