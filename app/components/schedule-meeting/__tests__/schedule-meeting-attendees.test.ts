import type { RootStore } from "@/core/stores/root.store";
import type { MeetingOptions } from "@/ee/calendar/meeting.schema";

import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  freeSlotsAction: vi.fn(),
  meetingEventAction: vi.fn(),
  meetingOptionsAction: vi.fn(),
  scheduleMeetingAction: vi.fn(),
  updateMeetingAction: vi.fn(),
  cancelMeetingAction: vi.fn(),
}));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/calendar/schedule-actions", () => actions);

import { ScheduleMeetingModalStore } from "../schedule-meeting-modal.store";

const COMPANY = {
  typeId: "20000000-0000-4000-8000-000000000001",
  recordId: "20000000-0000-4000-8000-000000000002",
};
const CONTACT_TYPE_ID = "20000000-0000-4000-8000-000000000003";

function person(index: number, email: string, name: string | null) {
  return { email, name, ref: { typeId: CONTACT_TYPE_ID, recordId: `20000000-0000-4000-8000-00000000001${index}` } };
}

const OPTIONS: MeetingOptions = {
  calendars: [
    {
      id: "20000000-0000-4000-8000-000000000004",
      name: "Meetings",
      accountLabel: null,
      provider: "google",
    } as MeetingOptions["calendars"][number],
  ],
  attendees: [person(1, "ada@example.com", "Ada Lovelace"), person(2, "alan@example.com", null)],
  actionLists: [],
  blockedReason: null,
};

const request = vi.fn();

async function started() {
  const store = new ScheduleMeetingModalStore({
    appMode: "cloud",
    registerModalStore: vi.fn(),
    localeStore: { getTranslation: (key: string) => key },
    passkeyConfirmationStore: { request },
    recordWorkspaceStore: { invalidate: vi.fn() },
  } as unknown as RootStore);
  store.start({ record: COMPANY, title: "Meeting with Example Ltd", date: "2026-11-26", timeZone: "Europe/Berlin" });
  await vi.waitFor(() => expect(store.options).toEqual(OPTIONS));
  return store;
}

beforeEach(() => {
  vi.clearAllMocks();
  actions.meetingOptionsAction.mockResolvedValue({ ok: true, data: OPTIONS });
  actions.freeSlotsAction.mockResolvedValue({ ok: true, data: { slots: [] } });
  actions.scheduleMeetingAction.mockResolvedValue({ ok: false, error: {} });
});

describe("a meeting started from a record", () => {
  it("invites nobody when it is saved as it opens", async () => {
    const store = await started();

    await store.onSubmit();

    expect(actions.scheduleMeetingAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ attendees: [], records: [COMPANY] }),
    );
  });

  it("invites the suggested people that were chosen and leaves out one that was chosen and removed", async () => {
    const store = await started();

    store.toggleAttendee("ada@example.com");
    store.toggleAttendee("alan@example.com");
    expect(store.form.attendees).toEqual(["ada@example.com", "alan@example.com"]);
    store.toggleAttendee("ada@example.com");
    await store.onSubmit();

    expect(actions.scheduleMeetingAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ attendees: [{ email: "alan@example.com" }], sendInvites: true }),
    );
  });

  it("sends the same meeting again after the confirmation, and only once when the person cancels", async () => {
    const asks = { ok: false, error: { errors: [] }, code: "recordConfirmationRequired" };
    const store = await started();

    actions.scheduleMeetingAction.mockResolvedValue(asks);
    request.mockResolvedValue(false);
    await store.onSubmit();
    expect(actions.scheduleMeetingAction).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledExactlyOnceWith("createFollowUp");
    expect(store.isOpen).toBe(true);

    actions.scheduleMeetingAction.mockClear();
    actions.scheduleMeetingAction
      .mockResolvedValueOnce(asks)
      .mockResolvedValueOnce({ ok: true, data: { warnings: [] } });
    request.mockResolvedValue(true);
    await store.onSubmit();
    const [[first], [second]] = actions.scheduleMeetingAction.mock.calls;
    expect(second).toEqual(first);
    expect(store.isOpen).toBe(false);
  });
});
