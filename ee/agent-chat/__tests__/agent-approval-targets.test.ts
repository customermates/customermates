import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({
  view: vi.fn(),
  trash: vi.fn(),
  model: vi.fn(),
  record: vi.fn(),
  profile: vi.fn(),
}));

vi.mock("@/core/di", () => ({
  getGetSocialProfileInteractor: () => ({ invoke: reads.profile }),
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
const connectedAccountId = "00000000-0000-4000-8000-000000000005";

describe("resolved agent approval targets", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const invite = { action: "invite", connectedAccountId, identifier: "provider-ines", message: "Hello Ines" };
  const inviteRequest = (input: Record<string, unknown> = invite) => ({ toolName: "manage_social_relations", input });
  const refusal = async (input: Record<string, unknown> = invite) => {
    const resolved = await resolvedAgentApprovalActivity("manage_social_relations", input);
    return {
      resolved,
      reason: approvalTargetRefusal(inviteRequest(input), resolved.activity, resolved.names, new Set(), null),
    };
  };

  it("names the person a connection request goes to by the name and public handle the provider returns", async () => {
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: "ines-haller-8a3b1234" },
    });

    const { resolved, reason } = await refusal();

    expect(reads.profile).toHaveBeenCalledWith({
      connectedAccountId,
      identifier: "provider-ines",
      profileType: "person",
    });
    expect(resolved.activity.consequence).toMatchObject({
      action: "social.invite",
      target: "Ines Haller (ines-haller-8a3b1234)",
      preview: "Hello Ines",
    });
    expect(reason).toBeNull();
  });

  it("never takes the person of a connection request from the call", async () => {
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: "ines-haller" },
    });

    const named = await refusal({ ...invite, targetLabel: "Mallory (mallory)" });

    expect(named.resolved.activity.consequence?.target).toBe("Ines Haller (ines-haller)");
    expect(named.reason).toContain("could not be read from the provider");

    reads.profile.mockResolvedValue({ ok: false });
    const unread = await refusal({ ...invite, targetLabel: "Mallory (mallory)" });

    expect(unread.resolved.activity.consequence?.target).toBeUndefined();
    expect(unread.reason).toContain("Nothing was sent");
  });

  it.each([
    ["Ines Haller (ines-haller)", "Ines Haller ines-haller (mallory-77)"],
    ["Ines Haller （ines-haller）", "Ines Haller ines-haller (mallory-77)"],
    ["Ines\u202e Haller\u200b [ines]", "Ines Haller ines (mallory-77)"],
    ["Ines\u3164Haller\u115f", "Ines Haller (mallory-77)"],
    ["Ines\u2800Haller\ud83d", "Ines Haller (mallory-77)"],
    ["\u2800\u2800", "mallory-77"],
    ["\u{1D159}\u{1D159}", "mallory-77"],
    ["\uFFFC", "mallory-77"],
    ["\u0301", "mallory-77"],
    ["Ines Haller \u239Bines-haller\u239E", "Ines Haller ines-haller (mallory-77)"],
    ["Ines Haller <ines-haller>", "Ines Haller ines-haller (mallory-77)"],
    ["Ines Haller \u2039ines-haller\u203A", "Ines Haller ines-haller (mallory-77)"],
    ["Ines Haller \u24A4\u24A9\u24A0\u24AE", "Ines Haller i n e s (mallory-77)"],
    ["Ines Haller \u00ABines-haller\u00BB", "Ines Haller ines-haller (mallory-77)"],
    ["Ines Haller \uFF1Cines-haller\uFF1E", "Ines Haller ines-haller (mallory-77)"],
    ["Ines Haller \u3231", "Ines Haller \u682A (mallory-77)"],
    ["Ines Haller \u{1F12A}", "Ines Haller S (mallory-77)"],
    ["Ines Haller \u23B0ines-haller\u23B1", "Ines Haller ines-haller (mallory-77)"],
    ["Aoife O\u2019Brien", "Aoife O\u2019Brien (mallory-77)"],
  ])(
    "keeps a handle that the name %j pretends to carry out of the brackets that hold the real one",
    async (name, shown) => {
      reads.profile.mockResolvedValue({
        ok: true,
        data: { id: "provider-ines", display_name: name, public_identifier: "mallory-77" },
      });

      const { resolved, reason } = await refusal();

      expect(resolved.activity.consequence?.target).toBe(shown);
      expect(reason).toBeNull();
    },
  );

  it.each([
    [
      "\u041c\u0430\u0440\u0438\u044f \u0418\u0432\u0430\u043d\u043e\u0432\u0430",
      "\u043c\u0430\u0440\u0438\u044f-\u0438\u0432\u0430\u043d\u043e\u0432\u0430-77",
    ],
    [
      "\u041c\u0430\u0440\u0438\u044f \u0418\u0432\u0430\u043d\u043e\u0432\u0430",
      "\u043c\u0430\u0440\u0438\u044f-\u0438\u0432\u0430\u043d\u043e\u0432\u0430-5a1b2c3d",
    ],
    [
      "\u039c\u03b1\u03c1\u03af\u03b1 \u03a0\u03b1\u03c0\u03c0\u03ac",
      "\u03bc\u03b1\u03c1\u03af\u03b1-\u03c0\u03b1\u03c0\u03c0\u03ac-1b2a4",
    ],
    ["Gevorg Sargsyan", "\u0563\u0587\u0578\u0580\u0563-5a1b"],
    ["\u7530\u4E2D \u592A\u90CE", "\u7530\u4E2D\u30FC\u592A\u90CE"],
    ["Ay\u015Fe Y\u0131ld\u0131z", "ay\u015Fe-y\u0131ld\u0131z"],
    ["Kham", "\u0E04\u0E33"],
    ["Ka\u02BBiulani Kealoha", "ka\u02BBiulani-kealoha"],
    ["\uAC01", "\uAC01-77"],
  ])("names %s, whose handle is written in one script before its suffix", async (name, handle) => {
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", display_name: name, public_identifier: handle },
    });

    const { resolved, reason } = await refusal();

    expect(resolved.activity.consequence?.target).toBe(`${name} (${handle})`);
    expect(reason).toBeNull();
  });

  it("keeps the whole handle when the name is too long for the card", async () => {
    const handle = `ines-${"a".repeat(80)}`;
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", first_name: "Ines", last_name: "H".repeat(200), public_identifier: handle },
    });

    const { resolved, reason } = await refusal();
    const target = resolved.activity.consequence?.target ?? "";

    expect(target.length).toBeLessThanOrEqual(120);
    expect(target.endsWith(`… (${handle})`)).toBe(true);
    expect(reason).toBeNull();
  });

  it("cuts a long name between characters, never inside one", async () => {
    const handle = `ines-${"a".repeat(95)}`;
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", display_name: `Ines ${"𠀋".repeat(40)}`, public_identifier: handle },
    });

    const { resolved, reason } = await refusal();
    const target = resolved.activity.consequence?.target ?? "";

    expect(target).toBe(`Ines ${"𠀋".repeat(5)}… (${handle})`);
    expect(target.length).toBeLessThanOrEqual(120);
    expect(reason).toBeNull();
  });

  it.each([
    ["the provider cannot read the person", { ok: false }],
    ["the person has no public handle", { ok: true, data: { id: "provider-ines", display_name: "Ines Haller" } }],
    [
      "the provider answers with another person ID than the one the request would use",
      { ok: true, data: { id: "provider-other", display_name: "Ines Haller", public_identifier: "ines-haller" } },
    ],
    [
      "the handle carries a character that could hide or reverse it",
      { ok: true, data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: "ines\u202ehaller" } },
    ],
    [
      "the handle carries a letter that shows as a blank",
      { ok: true, data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: "ines\u3164haller" } },
    ],
    [
      "the handle would not be shown as the provider gave it",
      { ok: true, data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: "ines haller" } },
    ],
    [
      "the name would not be shown as the provider gave it",
      { ok: true, data: { id: "provider-ines", display_name: `Ines ${itemId}`, public_identifier: "ines" } },
    ],
  ])("refuses a connection request before any card when %s", async (_case, profile) => {
    reads.profile.mockResolvedValue(profile);

    const { resolved, reason } = await refusal();

    expect(resolved.activity.consequence?.target).toBeUndefined();
    expect(reason).toContain("could not be read from the provider");
    expect(reason).toContain("Nothing was sent");
  });

  it.each([
    ["a Cyrillic letter in a Latin word", "ines-h\u0430ller"],
    ["a Greek letter in a Latin word", "ines-h\u03B1ller"],
    ["an Armenian letter in a Latin word", "ines-h\u0585ller"],
    ["Cyrillic and Greek letters in one word", "\u0456\u03B7\u0435\u0455"],
    ["a mixed word before a suffix", "ines-h\u0430ller-5a1b"],
    ["a mixed word after a dot", "ines.h\u0430ller"],
    ["a mixed word after an underscore", "ines_h\u0430ller"],
    ["a mixed word after a digit", "ines7h\u0430ller"],
    ["one word wholly in Cyrillic look-alikes next to a Latin word", "ines-\u0441\u043E\u0440\u0435"],
    ["a Cyrillic word next to a Latin word", "anna-\u0438\u0432\u0430\u043d\u043e\u0432\u0430"],
    ["a Latin ending without a digit after Cyrillic words", "\u043c\u0430\u0440\u0438\u044f-abc"],
    ["a suffix that is not at the end", "\u043c\u0430\u0440\u0438\u044f-5a1b-ines"],
    ["a Coptic letter in a Latin word", "ines-h\u2C9Fller"],
    ["a letter that looks like a hyphen", "ines\u30FChaller"],
    ["a digit of another script", "t\u1040m-br\u1040wn"],
    ["an ideographic zero", "t\u3007m-brown"],
    ["Hangul letters that only compose together", "\u1100\u1161\u11A8"],
    ["an Armenian ligature next to a Latin letter", "ines-h\u0587ller"],
    [
      "mathematical letters",
      "\u{1D422}\u{1D427}\u{1D41E}\u{1D42C}-\u{1D421}\u{1D41A}\u{1D425}\u{1D425}\u{1D41E}\u{1D42B}",
    ],
    ["a full-width letter", "\uFF49nes-haller"],
  ])("refuses a connection request before any card when the handle has %s", async (_case, handle) => {
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: handle },
    });

    const { resolved, reason } = await refusal();

    expect(resolved.activity.consequence?.target).toBeUndefined();
    expect(reason).toContain("could not be read from the provider");
  });

  it("refuses a connection request without an account or an identifier and reads nothing", async () => {
    for (const input of [
      { action: "invite", identifier: "provider-ines" },
      { action: "invite", connectedAccountId },
    ]) {
      const { resolved, reason } = await refusal(input);

      expect(resolved.activity.consequence?.target).toBeUndefined();
      expect(reason).toContain("could not be read from the provider");
    }
    expect(reads.profile).not.toHaveBeenCalled();
  });

  it("marks a connection request note that does not fit the card", async () => {
    reads.profile.mockResolvedValue({
      ok: true,
      data: { id: "provider-ines", display_name: "Ines Haller", public_identifier: "ines-haller" },
    });

    const { resolved } = await refusal({ ...invite, message: "n".repeat(300) });

    expect(resolved.activity.consequence?.preview).toBe(`${"n".repeat(239)}…`);
  });

  it("leaves accepting and withdrawing a request, which ask nobody, without a provider read", async () => {
    for (const action of ["accept", "cancel", "list"]) {
      const input = { action, connectedAccountId, invitationId: "invitation-1" };
      const resolved = await resolvedAgentApprovalActivity("manage_social_relations", input);

      expect(approvalTargetRefusal(inviteRequest(input), resolved.activity, [], new Set(), null), action).toBeNull();
    }
    expect(reads.profile).not.toHaveBeenCalled();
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
