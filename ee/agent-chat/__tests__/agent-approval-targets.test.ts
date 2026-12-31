import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({
  view: vi.fn(),
  trash: vi.fn(),
  model: vi.fn(),
  record: vi.fn(),
  thread: vi.fn(),
}));

vi.mock("@/core/di", () => ({
  getGetMessagingThreadInteractor: () => ({ invoke: reads.thread }),
  getManageDataViewsInteractor: () => ({ invoke: reads.view }),
  getQueryTrashInteractor: () => ({ invoke: reads.trash }),
  getGetRecordModelInteractor: () => ({ invoke: reads.model }),
  getGetRecordInteractor: () => ({ invoke: reads.record }),
}));

import { resolvedAgentApprovalActivity } from "../agent-approval-targets";
import { approvalTargetRefusal } from "../agent-approval-guard";

const itemId = "00000000-0000-4000-8000-000000000001";
const typeId = "00000000-0000-4000-8000-000000000002";
const recordId = "00000000-0000-4000-8000-000000000003";
const primaryFieldId = "00000000-0000-4000-8000-000000000004";

describe("resolved agent approval targets", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("names the person a chat reply goes to from the stored thread, never from the request", async () => {
    reads.thread.mockResolvedValue({
      ok: true,
      data: {
        thread: {
          provider: "linkedin",
          type: "single",
          name: "Jonas Becker",
          subject: null,
          participants: [
            { displayName: "Me", identifier: "me", isSelf: true },
            { displayName: "Ines Haller", identifier: "ines-haller" },
          ],
        },
      },
    });

    const reply = await resolvedAgentApprovalActivity("send_chat_message", {
      threadId: itemId,
      attendeeIdentifiers: ["someone-else"],
      chatName: "Tom Keller",
      text: "Hello",
    });

    expect(reads.thread).toHaveBeenCalledWith({ threadId: itemId, pageSize: 1 });
    expect(reply.activity.context?.labels).toEqual(["Ines Haller (ines-haller)"]);
    expect(reply.activity.consequence?.target).toBeUndefined();
    expect(reply.activity.consequence?.count).toBeUndefined();
    expect(reply.activity.consequence?.preview).toBe("Hello");
    expect(reply.names).toEqual([]);
    expect(JSON.stringify(reply.activity)).not.toMatch(/someone-else|Tom Keller|Jonas Becker/);
  });

  it("shows a group by its members and their number, with its name only in quotes", async () => {
    reads.thread.mockResolvedValue({
      ok: true,
      data: {
        thread: {
          provider: "whatsapp",
          type: "group",
          name: "Ines Haller",
          subject: null,
          participants: [
            { displayName: "Me", identifier: "4915100000000", isSelf: true },
            { displayName: "Tom Keller", identifier: "4915100000001" },
            { displayName: null, identifier: "4915100000002" },
            { displayName: "Ana", identifier: "4915100000003" },
            { displayName: "Ben", identifier: "4915100000004" },
            { displayName: "Cem", identifier: "4915100000005" },
          ],
        },
      },
    });

    const reply = await resolvedAgentApprovalActivity("send_chat_message", { threadId: itemId, text: "Hello" });

    expect(reply.activity.context).toEqual({
      labels: ["“Ines Haller”", "Tom Keller (+4915100000001)", "+4915100000002"],
      additionalCount: 3,
    });
  });

  it("falls back to the handle when a name is blank or made of control characters", async () => {
    reads.thread.mockResolvedValue({
      ok: true,
      data: {
        thread: {
          provider: "linkedin",
          type: "group",
          name: " ",
          subject: null,
          participants: [
            { displayName: "", identifier: "ines-haller" },
            { displayName: "\u202e\u202d", identifier: "jonas-becker" },
          ],
        },
      },
    });

    const reply = await resolvedAgentApprovalActivity("send_chat_message", { threadId: itemId, text: "Hello" });

    expect(reply.activity.context?.labels).toEqual(["ines-haller", "jonas-becker"]);
  });

  it("names an email reply by its subject and its recipients by the call", async () => {
    reads.thread.mockResolvedValue({
      ok: true,
      data: {
        thread: {
          provider: "google",
          type: "single",
          name: null,
          subject: "Rollout plan",
          participants: [{ displayName: "Ines Haller", identifier: "ines.haller@brightwave.example" }],
        },
      },
    });

    const reply = await resolvedAgentApprovalActivity("send_email", {
      threadId: itemId,
      to: [{ identifier: "ines.haller@brightwave.example" }],
      subject: "Re: Rollout plan",
      body: "Hello",
    });

    expect(reply.activity.context?.labels).toEqual(["Rollout plan"]);
    expect(reply.activity.consequence?.target).toBe("ines.haller@brightwave.example");

    await resolvedAgentApprovalActivity("send_email", { connectedAccountId: itemId, to: [], subject: "s", body: "b" });
    expect(reads.thread).toHaveBeenCalledTimes(1);
  });

  it("refuses a chat reply whose conversation cannot be read or named", async () => {
    const request = { toolName: "send_chat_message", input: { threadId: itemId, text: "Hello" } };

    reads.thread.mockResolvedValue({ ok: false, error: { code: "threadNotFound" } });
    const missing = await resolvedAgentApprovalActivity(request.toolName, request.input);
    expect(missing.activity.context).toBeUndefined();
    expect(approvalTargetRefusal(request, missing.activity, missing.names, new Set(), null)).toContain(
      "could not be read",
    );

    reads.thread.mockResolvedValue({
      ok: true,
      data: { thread: { provider: "linkedin", type: "single", name: "Ines Haller", subject: null, participants: [] } },
    });
    const unnamed = await resolvedAgentApprovalActivity(request.toolName, request.input);
    expect(approvalTargetRefusal(request, unnamed.activity, unnamed.names, new Set(), null)).toContain(
      "Nothing was sent",
    );

    reads.thread.mockResolvedValue({
      ok: true,
      data: {
        thread: {
          provider: "linkedin",
          type: "single",
          name: null,
          subject: null,
          participants: [{ displayName: "Ines Haller", identifier: "ines-haller" }],
        },
      },
    });
    const named = await resolvedAgentApprovalActivity(request.toolName, request.input);
    expect(approvalTargetRefusal(request, named.activity, named.names, new Set(), null)).toBeNull();

    const start = { toolName: "send_chat_message", input: { attendeeIdentifiers: ["ines-haller"], text: "Hello" } };
    const started = await resolvedAgentApprovalActivity(start.toolName, start.input);
    expect(approvalTargetRefusal(start, started.activity, started.names, new Set(), null)).toBeNull();
  });

  it("uses the current saved-view name and refuses a different requested name", async () => {
    reads.view.mockResolvedValue({
      ok: true,
      data: { items: [{ name: "Q1 pipeline (old)" }] },
    });
    const input = {
      action: "delete",
      surfaceKey: "dashboard",
      viewKey: itemId,
      name: "PB big proposals",
    };
    const wrong = await resolvedAgentApprovalActivity("manage_data_views", input);
    expect(wrong.activity.context).toBeUndefined();
    const exact = await resolvedAgentApprovalActivity("manage_data_views", {
      ...input,
      name: "Q1 pipeline (old)",
    });
    expect(exact.activity.context?.labels).toEqual(["Q1 pipeline (old)"]);
    expect(exact.names).toEqual(["Q1 pipeline (old)"]);
    expect(reads.view).toHaveBeenCalledWith({
      action: "read",
      surfaceKey: "dashboard",
      viewKey: itemId,
    });
  });

  it.each(["Pipeline: Q4", "Umsatz: Oktober", "Q1 pipeline (old)"])(
    "accepts the full saved-view name %s while keeping the card label short",
    async (name) => {
      reads.view.mockResolvedValue({ ok: true, data: { items: [{ name }] } });
      const request = {
        toolName: "manage_data_views",
        input: {
          action: "delete",
          surfaceKey: "dashboard",
          viewKey: itemId,
          name,
        },
      };
      const resolved = await resolvedAgentApprovalActivity(request.toolName, request.input);
      expect(resolved.names).toEqual([name]);
      expect(
        approvalTargetRefusal(request, resolved.activity, resolved.names, new Set(), `Delete "${name}".`),
      ).toBeNull();
      expect(
        approvalTargetRefusal(request, resolved.activity, resolved.names, new Set(), 'Delete "Wrong view".'),
      ).toContain('"Wrong view" was not found');
    },
  );

  it("refuses a saved view that is no longer present", async () => {
    reads.view.mockResolvedValue({ ok: true, data: { items: [] } });
    const request = {
      toolName: "manage_data_views",
      input: {
        action: "delete",
        surfaceKey: "dashboard",
        viewKey: itemId,
        name: "Pipeline: Q4",
      },
    };
    const resolved = await resolvedAgentApprovalActivity(request.toolName, request.input);
    expect(
      approvalTargetRefusal(request, resolved.activity, resolved.names, new Set(), 'Delete "Pipeline: Q4".'),
    ).toContain("could not be found");
  });

  it("names the selected Trash item and refuses a missing item", async () => {
    reads.trash.mockResolvedValueOnce({
      ok: true,
      data: {
        total: 1,
        items: [{ id: itemId, kind: "view", label: "Q1 pipeline (old)" }],
      },
    });
    const selected = await resolvedAgentApprovalActivity("manage_trash", {
      action: "delete_permanently",
      itemIds: [itemId],
    });
    expect(selected.activity.context?.labels).toEqual(["view: Q1 pipeline (old)"]);
    expect(selected.names).toEqual(["Q1 pipeline (old)"]);
    expect(reads.trash).toHaveBeenCalledWith({
      itemIds: [itemId],
      page: 1,
      pageSize: 100,
    });
    reads.trash.mockResolvedValueOnce({
      ok: true,
      data: { total: 0, items: [] },
    });
    const missing = await resolvedAgentApprovalActivity("manage_trash", {
      action: "delete_permanently",
      itemIds: [itemId],
    });
    expect(missing.activity.context).toBeUndefined();
    expect(missing.activity.permanent).toBe(true);
    reads.trash.mockResolvedValueOnce({
      ok: true,
      data: {
        total: 1,
        items: [{ id: recordId, kind: "view", label: "Different view" }],
      },
    });
    const wrongItem = await resolvedAgentApprovalActivity("manage_trash", {
      action: "delete_permanently",
      itemIds: [itemId],
    });
    expect(wrongItem.activity.context).toBeUndefined();
  });

  it("names the record and list resolved from the exact record reference", async () => {
    reads.model.mockResolvedValue({
      ok: true,
      data: { types: [{ id: typeId, label: "Deal", primaryFieldId }] },
    });
    reads.record.mockResolvedValue({
      ok: true,
      data: {
        fields: [
          {
            fieldId: primaryFieldId,
            result: {
              state: "value",
              value: { kind: "text", value: "Lowell renewal" },
            },
          },
        ],
      },
    });
    const activity = await resolvedAgentApprovalActivity("mutate_crm_record", {
      mutation: { action: "delete", ref: { typeId, recordId } },
    });
    expect(activity.activity.context?.labels).toEqual(["Deal: Lowell renewal"]);
    expect(activity.names).toEqual(["Lowell renewal"]);
  });

  it.each(["Long record " + "L".repeat(90), "Langer Datensatz " + "M".repeat(90), "Lowell renewal"])(
    "accepts the full record title for %s while keeping the card label short",
    async (name) => {
      reads.model.mockResolvedValue({
        ok: true,
        data: { types: [{ id: typeId, label: "Deal", primaryFieldId }] },
      });
      reads.record.mockResolvedValue({
        ok: true,
        data: {
          fields: [
            {
              fieldId: primaryFieldId,
              result: { state: "value", value: { kind: "text", value: name } },
            },
          ],
        },
      });
      const request = {
        toolName: "mutate_crm_record",
        input: { mutation: { action: "delete", ref: { typeId, recordId } } },
      };
      const resolved = await resolvedAgentApprovalActivity(request.toolName, request.input);
      expect(resolved.names).toEqual([name]);
      expect(resolved.activity.context?.labels[0].length).toBeLessThanOrEqual(80);
      expect(
        approvalTargetRefusal(request, resolved.activity, resolved.names, new Set(), `Move "${name}" to Trash.`),
      ).toBeNull();
      expect(
        approvalTargetRefusal(request, resolved.activity, resolved.names, new Set(), 'Move "Wrong record" to Trash.'),
      ).toContain('"Wrong record" was not found');
    },
  );

  it("refuses an approval when the referenced record cannot be read", async () => {
    reads.model.mockResolvedValue({
      ok: true,
      data: { types: [{ id: typeId, label: "Deal", primaryFieldId }] },
    });
    reads.record.mockResolvedValue({ ok: false });
    const activity = await resolvedAgentApprovalActivity("mutate_crm_record", {
      mutation: { action: "delete", ref: { typeId, recordId } },
    });
    expect(activity.activity.context).toBeUndefined();
    expect(activity.names).toEqual([]);
  });
});
