import type { RecordField, RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordAccessMap, RecordReadScope } from "@/features/records/record-query.schema";

import { describe, expect, it, vi } from "vitest";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { createMockUserWithPermissions } from "@/tests/helpers/mock-user";

import { RecordSuggestionSignals } from "../record-suggestion-signals";

const PROJECTS = "70000000-0000-4000-8000-000000000001";
const SECRET = "70000000-0000-4000-8000-000000000002";
const POSITIONS = "70000000-0000-4000-8000-000000000003";
const ARCHIVE = "70000000-0000-4000-8000-000000000004";
const CLIENTS = "70000000-0000-4000-8000-000000000005";
const CONTACTS = "70000000-0000-4000-8000-000000000006";

type ListState = { embedded?: boolean; archived?: boolean; hidden?: boolean; position?: number };
type Access = "none" | "own" | "all";

function list(id: string, label: string, state: ListState = {}) {
  return {
    id,
    label,
    pluralLabel: label,
    icon: "list",
    description: "",
    primaryFieldId: null,
    parentRelationshipId: null,
    archived: state.archived ?? false,
    embedded: state.embedded ?? false,
    navigationVisible: !state.embedded && !state.hidden,
    position: state.position ?? 0,
  };
}

const contactDetails = (typeId: string) =>
  ({ id: `channels-${typeId}`, typeId, valueType: "channels", archived: false }) as RecordField;

const model = (types: RecordModel["types"], fields: RecordField[] = []): RecordModel => ({
  revision: 4,
  types,
  fields,
  relationships: [],
  accessPresets: [],
  capabilities: [],
});

const examplesIn = (typeId: string, count: number): RecordRef[] =>
  Array.from({ length: count }, (_, index) => ({ typeId, recordId: `example-${index}` }));

function signals({
  model,
  records = {},
  access,
  examples = [],
  creatable = [],
}: {
  model: RecordModel;
  records?: Record<string, string[]>;
  access: Record<string, Access>;
  examples?: RecordRef[];
  creatable?: string[];
}) {
  const user = createMockUserWithPermissions([]);
  const accessMap: RecordAccessMap = new Map(
    Object.entries(access).map(([typeId, scope]) => [typeId, { userId: user.id, access: scope }]),
  );
  const hasReadableRecord = vi.fn((typeId: string, _scope: RecordReadScope, exceptIds: string[] = []) =>
    Promise.resolve((records[typeId] ?? []).some((id) => !exceptIds.includes(id))),
  );
  const policy = {
    load: vi.fn().mockResolvedValue({
      actor: { id: user.id },
      access: () => accessMap,
      allowed: (typeId: string, action: string) => action === "create" && creatable.includes(typeId),
      canReadType: (typeId: string) => (access[typeId] ?? "none") !== "none",
      readScope: (typeId: string) => access[typeId] ?? "none",
      memberScope: { userId: user.id, access: "own" },
    }),
  };
  const setups = {
    findExampleRecords: vi.fn().mockResolvedValue(examples),
  };
  const subject = () =>
    new RecordSuggestionSignals(
      { getModel: vi.fn().mockResolvedValue(model), hasReadableRecord } as never,
      policy as never,
      setups as never,
    );
  return {
    hasReadableRecord,
    read: () => runWithTenant(user, () => subject().read()),
    contactsStep: () => runWithTenant(user, () => subject().contactsStep()),
  };
}

describe("record suggestion signals", () => {
  it("reports records from any readable list and stops at the first one with an own record", async () => {
    const { hasReadableRecord, read } = signals({
      model: model([
        list(SECRET, "Secrets"),
        list(POSITIONS, "Positions", { embedded: true }),
        list(ARCHIVE, "Archive", { archived: true }),
        list(PROJECTS, "Projects"),
        list(CLIENTS, "Clients"),
      ]),
      records: { [SECRET]: ["a"], [POSITIONS]: ["b"], [ARCHIVE]: ["c"], [PROJECTS]: ["d", "e"], [CLIENTS]: ["f"] },
      access: { [SECRET]: "none", [PROJECTS]: "own", [CLIENTS]: "all", [POSITIONS]: "all", [ARCHIVE]: "all" },
    });

    expect(await read()).toEqual({ records: true, ownRecords: true });
    expect(hasReadableRecord.mock.calls).toEqual([[PROJECTS, expect.objectContaining({ access: "own" }), []]]);
  });

  it("reports no records for a workspace without lists or with only empty lists", async () => {
    const empty = signals({ model: model([]), access: {} });
    expect(await empty.read()).toEqual({ records: false, ownRecords: false });
    expect(empty.hasReadableRecord).not.toHaveBeenCalled();

    const quiet = signals({ model: model([list(PROJECTS, "Projects")]), access: { [PROJECTS]: "all" } });
    expect(await quiet.read()).toEqual({ records: false, ownRecords: false });
    expect(quiet.hasReadableRecord).toHaveBeenCalledTimes(1);
  });

  it("does not take the examples of the setup for own records", async () => {
    const examples = [...examplesIn(PROJECTS, 3), ...examplesIn(CLIENTS, 2)];
    const lists = {
      model: model([list(PROJECTS, "Projects"), list(CLIENTS, "Clients")]),
      access: { [PROJECTS]: "all", [CLIENTS]: "all" } as const,
      examples,
    };
    const records = { [PROJECTS]: ["example-0", "example-1", "example-2"], [CLIENTS]: ["example-0", "example-1"] };

    expect(await signals({ ...lists, records }).read()).toEqual({ records: true, ownRecords: false });
    expect(
      await signals({ ...lists, records: { ...records, [CLIENTS]: ["example-0", "example-1", "own"] } }).read(),
    ).toEqual({ records: true, ownRecords: true });
  });
});

describe("contacts step", () => {
  const lists = model(
    [
      list(CONTACTS, "Contacts", { position: 3 }),
      list(PROJECTS, "Projects", { position: 1 }),
      list(CLIENTS, "Clients", { position: 2 }),
      list(SECRET, "Hidden", { position: 0, hidden: true }),
    ],
    [contactDetails(CONTACTS), contactDetails(CLIENTS), contactDetails(SECRET)],
  );
  const access = { [CONTACTS]: "all", [PROJECTS]: "all", [CLIENTS]: "all", [SECRET]: "all" } as const;

  it("names the first list with contact details that the member may add to", async () => {
    const creatable = [CONTACTS, PROJECTS, CLIENTS, SECRET];

    expect(await signals({ model: lists, access, creatable }).contactsStep()).toEqual({
      typeId: CLIENTS,
      added: false,
    });
    expect(await signals({ model: lists, access, creatable: [CONTACTS, PROJECTS] }).contactsStep()).toEqual({
      typeId: CONTACTS,
      added: false,
    });
    expect(
      await signals({ model: lists, access: { ...access, [CLIENTS]: "none" }, creatable }).contactsStep(),
    ).toMatchObject({ typeId: CONTACTS });
  });

  it("leaves out a list of which the member sees only the own records", async () => {
    const creatable = [CONTACTS, CLIENTS];

    expect(
      await signals({ model: lists, access: { ...access, [CLIENTS]: "own" }, creatable }).contactsStep(),
    ).toMatchObject({ typeId: CONTACTS });
    expect(
      await signals({ model: lists, access: { [CLIENTS]: "own", [CONTACTS]: "own" }, creatable }).contactsStep(),
    ).toBeNull();
  });

  it("has no step without such a list", async () => {
    expect(await signals({ model: lists, access, creatable: [PROJECTS] }).contactsStep()).toBeNull();
  });

  it("is done with the first contact that is no example", async () => {
    const examples = examplesIn(CLIENTS, 2);
    const step = (ids: string[]) =>
      signals({ model: lists, access, creatable: [CLIENTS], examples, records: { [CLIENTS]: ids } }).contactsStep();

    expect(await step(["example-0", "example-1"])).toEqual({ typeId: CLIENTS, added: false });
    expect(await step(["own"])).toEqual({ typeId: CLIENTS, added: true });
    expect(await step(["example-1", "example-0", "own"])).toEqual({ typeId: CLIENTS, added: true });
  });
});
