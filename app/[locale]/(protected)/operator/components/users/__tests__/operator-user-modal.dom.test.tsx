import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { OperatorUserRowDto } from "@/ee/operator/operator-lists.schema";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  readDetail: vi.fn(),
  report: vi.fn(),
  passThrough: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDescriptiveShortDateTime: () => "" }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ operatorUsersStore: {} }) }));
vi.mock("@/core/errors/report-application-error", () => ({ reportApplicationError: harness.report }));
vi.mock("@/components/modal/hooks/use-delete-confirmation", () => ({
  useDeleteConfirmation: () => ({ showConfirmation: vi.fn() }),
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
vi.mock("../../use-operator-chip-options", () => ({
  PLATFORM_ACCESS_GRANTED: "true",
  useOperatorChipOptions: () => ({ accountStatus: [], platformAccess: [] }),
}));
vi.mock("../../operator-chip-select", () => ({ OperatorChipSelect: () => null }));
vi.mock("../../../users/actions", () => ({ getOperatorUserDetailAction: harness.readDetail }));
vi.mock("@/components/modal/app-modal", () => ({
  AppModal: harness.passThrough,
  AppModalTitle: harness.passThrough,
}));
vi.mock("@/components/forms/form-footer-actions", () => ({ FormFooterActions: () => null }));
vi.mock("@/components/forms/form-number-input", () => ({ FormNumberInput: () => null }));
vi.mock("@/components/shared/info-row", () => ({ InfoRow: harness.passThrough }));

import { OperatorUserModal } from "../operator-user-modal";

const USER: OperatorUserRowDto = {
  id: "00000000-0000-4000-8000-000000000001",
  firstName: "Ada",
  lastName: "Example",
  email: "ada@example.com",
  status: "active",
  isPlatformOperator: false,
  lastActiveAt: null,
  createdAt: new Date("2026-09-01T00:00:00.000Z"),
  updatedAt: new Date("2026-09-01T00:00:00.000Z"),
  companyId: "00000000-0000-4000-8000-000000000002",
  workspaceLabel: "example.com",
  workspaceTags: [],
  plan: null,
  subscriptionStatus: null,
  subscriptionQuantity: null,
  subscriptionUpdatedAt: null,
  adProvider: null,
  adIdentifierKind: null,
  remainingMicrocents: null,
  limitMicrocents: null,
  creditsBlockedReason: null,
};

let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  root = createRoot(document.createElement("div"));
});

afterEach(() => act(() => root.unmount()));

it("reports that the details of the person could not be read", async () => {
  const failure = new Error("offline");
  harness.readDetail.mockRejectedValueOnce(failure);
  await act(async () => {
    root.render(<OperatorUserModal user={USER} onClose={() => {}} />);
    await Promise.resolve();
  });
  expect(harness.report).toHaveBeenCalledExactlyOnceWith(failure);
});
