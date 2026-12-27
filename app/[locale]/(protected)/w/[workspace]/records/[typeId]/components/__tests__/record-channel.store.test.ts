import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAutoObservable } from "mobx";
import type { RecordEditorStore } from "../record-editor.store";
import { RecordChannelStore } from "../record-channel.store";
import { registerWorkspaceChangedHandler } from "@/core/errors/workspace-changed-notice";
import { WORKSPACE_CHANGED_DIGEST } from "@/core/errors/workspace-changed";

const mocks = vi.hoisted(() => ({ search: vi.fn(), check: vi.fn(), resolve: vi.fn(), toast: vi.fn() }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => ({
  searchRecordChannelsAction: mocks.search,
  checkRecordIdentityAction: mocks.check,
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/inbox/actions", () => ({
  resolveProviderProfileAction: mocks.resolve,
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: mocks.toast }));
const candidate = {
  provider: "mail" as const,
  value: "person@example.test",
  messagingId: null,
  displayName: "Person",
  profileUrl: null,
};
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
function fixture(permissions = true) {
  const changed = vi.fn();
  const editor = makeAutoObservable({
    form: { identities: [] as Array<typeof candidate> },
    record: { ref: { recordId: "record" } },
    presentation: { typeId: "type" },
    isDisabled: false,
    rootStore: {
      userStore: { can: () => permissions },
      connectedAccountsStore: {
        ensureLoaded: vi.fn().mockResolvedValue(undefined),
        usableSendersFor: () => [{ id: "account" }],
      },
    },
    onChange: changed,
  });
  return { editor, changed, store: new RecordChannelStore(editor as unknown as RecordEditorStore) };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  mocks.search.mockResolvedValue({ ok: true, data: [] });
  mocks.check.mockResolvedValue({ ok: true, data: { available: true } });
});
afterEach(() => vi.useRealTimers());
describe("record channel suggestions", () => {
  it("discards an older response after the query changes and a response after closing", async () => {
    const old = deferred<unknown>(),
      latest = deferred<unknown>();
    mocks.search.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const { store } = fixture();
    store.setOpen(true);
    store.setQuery("Older person");
    await vi.advanceTimersByTimeAsync(300);
    store.setQuery("Latest person");
    await vi.advanceTimersByTimeAsync(300);
    old.resolve({ ok: true, data: [candidate] });
    await Promise.resolve();
    expect(store.mergedCandidates).toEqual([]);
    store.setOpen(false);
    latest.resolve({ ok: true, data: [candidate] });
    await Promise.resolve();
    expect(store.mergedCandidates).toEqual([]);
    expect(store.open).toBe(false);
  });
  it("shows what it finds while the record is being saved, and searches again when asked", async () => {
    const conversations = deferred<unknown>(),
      profile = deferred<unknown>();
    mocks.search.mockReturnValue(conversations.promise);
    mocks.resolve.mockReturnValue(profile.promise);
    const { store, editor } = fixture();
    store.setOpen(true);
    store.setQuery("https://www.linkedin.com/in/person");
    await vi.advanceTimersByTimeAsync(600);
    editor.isDisabled = true;
    conversations.resolve({ ok: true, data: [candidate] });
    profile.resolve({ ok: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(store).toMatchObject({ isSearching: false, isResolving: false, searchError: true });
    expect(store.mergedCandidates).toEqual([{ candidate, source: "conversation" }]);
    mocks.search.mockClear();
    await store.retrySearch();
    await vi.advanceTimersByTimeAsync(600);
    expect(mocks.search).toHaveBeenCalledOnce();
    expect(store.mergedCandidates).toHaveLength(1);
  });
  it("adds nothing when the record is being saved before the channel is checked", async () => {
    const { store, editor, changed } = fixture();
    const pending = deferred<unknown>();
    mocks.check.mockReturnValueOnce(pending.promise);
    store.setOpen(true);
    store.setQuery(candidate.value);
    const adding = store.selectCandidate(candidate);
    editor.isDisabled = true;
    pending.resolve({ ok: true, data: { available: true } });
    await adding;
    expect(changed).not.toHaveBeenCalled();
    expect(store.query).toBe(candidate.value);
  });
  it("keeps a manually entered channel available without inbox access or provider calls", async () => {
    const { store, changed } = fixture(false);
    store.setOpen(true);
    store.setQuery("PERSON@example.test");
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.search).not.toHaveBeenCalled();
    expect(mocks.resolve).not.toHaveBeenCalled();
    await store.addAsNew("mail");
    expect(changed).toHaveBeenCalledWith("identities", [{ provider: "mail", value: "person@example.test" }]);
  });
  it("deduplicates email-provider aliases and excludes channels already in the draft", async () => {
    const { store, editor } = fixture();
    editor.form.identities = [candidate];
    mocks.search.mockResolvedValue({ ok: true, data: [{ ...candidate, provider: "outlook" }] });
    store.setOpen(true);
    store.setQuery("Person");
    await vi.advanceTimersByTimeAsync(300);
    expect(store.mergedCandidates).toEqual([]);
    store.setQuery("person@example.test");
    expect(store.addAsNewOptions).toEqual([]);
  });
  it("checks and adds a manual social profile when the provider lookup is unavailable", async () => {
    const { store, changed } = fixture();
    mocks.resolve.mockRejectedValue(new Error("Provider unavailable"));
    store.setOpen(true);
    store.setQuery("https://www.linkedin.com/in/person");
    await store.addAsNew("linkedin");
    expect(mocks.check).toHaveBeenCalledWith({
      typeId: "type",
      recordId: "record",
      identity: { provider: "linkedin", value: "person" },
    });
    expect(changed).toHaveBeenCalledWith("identities", [{ provider: "linkedin", value: "person" }]);
    expect(store.query).toBe("");
  });
  it("does not add a manual profile after closing during an unavailable provider lookup", async () => {
    const { store, changed } = fixture();
    const pending = deferred<unknown>();
    mocks.resolve.mockReturnValue(pending.promise);
    store.setOpen(true);
    store.setQuery("https://www.linkedin.com/in/person");
    const adding = store.addAsNew("linkedin");
    await Promise.resolve();
    store.setOpen(false);
    pending.resolve({ ok: false });
    await adding;
    expect(mocks.check).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });
  it("refuses the manual fallback when the lookup reports a workspace change", async () => {
    const { store, changed } = fixture();
    const reload = vi.fn();
    const unregister = registerWorkspaceChangedHandler(reload);
    try {
      mocks.resolve.mockRejectedValue(
        Object.assign(new Error("Workspace changed"), {
          digest: WORKSPACE_CHANGED_DIGEST,
        }),
      );
      store.setOpen(true);
      store.setQuery("https://www.linkedin.com/in/person");
      await store.addAsNew("linkedin");
      expect(reload).toHaveBeenCalledOnce();
      expect(mocks.check).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
  it("preserves provider profile identity when adding a resolved handle", async () => {
    const { store, changed } = fixture();
    mocks.resolve.mockResolvedValue({
      ok: true,
      data: {
        provider: "linkedin",
        providerId: "urn:person",
        publicIdentifier: "person",
        displayName: "Resolved Person",
        profileUrl: "https://www.linkedin.com/in/person",
      },
    });
    store.setOpen(true);
    store.setQuery("https://www.linkedin.com/in/person");
    await vi.advanceTimersByTimeAsync(600);
    const [resolved] = store.mergedCandidates;
    expect(resolved.source).toBe("lookup");
    await store.selectCandidate(resolved.candidate);
    expect(changed.mock.calls[0][1][0]).toMatchObject({
      provider: "linkedin",
      messagingId: "urn:person",
      displayName: "Resolved Person",
    });
  });
  it("retains the draft on a uniqueness rejection and ignores approval arriving for another record", async () => {
    const { store, editor, changed } = fixture();
    store.setOpen(true);
    store.setQuery(candidate.value);
    mocks.check.mockResolvedValueOnce({ ok: false, error: { errors: ["Already linked"] } });
    await store.selectCandidate(candidate);
    expect(changed).not.toHaveBeenCalled();
    expect(store.query).toBe(candidate.value);
    expect(mocks.toast).toHaveBeenCalledOnce();
    const pending = deferred<unknown>();
    mocks.check.mockReturnValueOnce(pending.promise);
    const adding = store.selectCandidate(candidate);
    editor.record.ref.recordId = "different-record";
    pending.resolve({ ok: true, data: { available: true } });
    await adding;
    expect(changed).not.toHaveBeenCalled();
  });
});
