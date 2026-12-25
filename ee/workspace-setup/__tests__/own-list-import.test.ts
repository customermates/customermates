import type { ContactsStep } from "@/ee/agent-chat/agent-chat.schema";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/decorators/transaction-runner", () => ({ runInTransaction: (read: () => unknown) => read() }));

import { OwnListImport } from "../own-list-import";

const CONTACTS: ContactsStep = { typeId: "70000000-0000-4000-8000-000000000006", added: false };

function ownListImport(start: string | null, contacts: ContactsStep | null = CONTACTS) {
  const answers = start
    ? { existingData: { source: "user", confidence: 1, value: { format: "singleChoice", value: start } } }
    : {};
  const contactsStep = vi.fn().mockResolvedValue(contacts);
  const findCurrent = vi.fn().mockResolvedValue({ answers });
  return { target: new OwnListImport({ findCurrent }, { contactsStep }), contactsStep, findCurrent };
}

describe("OwnListImport", () => {
  it("opens the import of the first list with contact details for an own list", async () => {
    await expect(ownListImport("ownList").target.path()).resolves.toBe(`/records/${CONTACTS.typeId}?import=true`);
  });

  it.each(["sampleData", "empty", null])("opens nothing after the answer %s", async (start) => {
    const { target, contactsStep } = ownListImport(start);

    await expect(target.path()).resolves.toBeNull();
    expect(contactsStep).not.toHaveBeenCalled();
  });

  it("opens nothing without a setup or without a list to import into", async () => {
    const { target, findCurrent } = ownListImport("ownList");
    findCurrent.mockResolvedValue(null);

    await expect(target.path()).resolves.toBeNull();
    await expect(ownListImport("ownList", null).target.path()).resolves.toBeNull();
  });
});
