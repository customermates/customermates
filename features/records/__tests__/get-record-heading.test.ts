import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: () => {
    const t = (key: string) => key;
    return Promise.resolve(Object.assign(t, { raw: t }));
  },
}));
vi.mock("@/core/decorators/transaction-runner", () => ({
  runInTransaction: (fn: () => Promise<unknown>) => fn(),
}));

import { runWithTenant } from "@/core/decorators/tenant-context";
import { interactorFailureKind } from "@/core/validation/validation.utils";
import { createMockUser } from "@/tests/helpers/mock-user";

import type { RecordAccessPolicy } from "../record-access";
import type { RecordRepo } from "../record.repo";

import { createCrmPreset, presetId } from "../crm-preset";
import { GetRecordHeadingInteractor } from "../get-record-heading.interactor";

const companyId = "70000000-0000-4000-8000-000000000001";
const ref = { typeId: presetId(companyId, "organization"), recordId: "70000000-0000-4000-8000-000000000002" };

function heading({ found = true, readable = true, visible = true } = {}) {
  const model = createCrmPreset(companyId);
  const type = model.types.find((candidate) => candidate.id === ref.typeId);
  if (!type?.primaryFieldId) throw new Error("Expected a list with a name field");
  const record = {
    id: ref.recordId,
    typeId: ref.typeId,
    version: 1,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    assignments: [],
    values: [{ fieldId: type.primaryFieldId, state: "value", textValue: "Northwind" }],
  };
  const repo = {
    getModel: vi.fn(() => Promise.resolve(model)),
    getRecordCompanyWide: vi.fn(() => Promise.resolve(found ? record : null)),
    getVisibleFields: vi.fn(() => Promise.resolve(new Set(visible ? [type.primaryFieldId] : []))),
  } as unknown as RecordRepo;
  const policy = {
    load: () =>
      Promise.resolve({
        canRead: () => Promise.resolve(readable),
        access: () => new Map(),
        memberScope: { userId: "user", access: "all" },
      }),
  } as unknown as RecordAccessPolicy;
  const interactor = new GetRecordHeadingInteractor(repo, policy);
  return { type, read: () => runWithTenant(createMockUser(), () => interactor.invoke(ref)) };
}

describe("the name of a record and its list", () => {
  it("is what the browser tab of the record can show", async () => {
    const { type, read } = heading();

    expect(await read()).toEqual({
      ok: true,
      data: {
        title: { state: "value", value: { kind: "text", value: "Northwind" } },
        label: type.label,
        pluralLabel: type.pluralLabel,
      },
    });
  });

  it("keeps a name the person may not see to itself", async () => {
    const result = await heading({ visible: false }).read();

    expect(result.ok && result.data.title).toEqual({ state: "restricted" });
  });

  it.each([
    ["not_found", { found: false }],
    ["authorization", { readable: false }],
  ] as const)("fails with %s", async (kind, options) => {
    const result = await heading(options).read();

    expect(result.ok ? null : interactorFailureKind(result.error)).toBe(kind);
  });
});
