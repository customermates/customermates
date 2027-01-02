import { BaseStore } from "@/core/base/base.store";
import type { RootStore } from "@/core/stores/root.store";
import type { IdentityRecordCreateChoice } from "@/features/records/get-identity-record-choices.interactor";
import type { RecordIdentityReference } from "@/features/records/record-identity-reference.schema";
import type { RecordIdentityInput } from "@/features/records/record-identity.schema";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { MutateRecordInput, RecordOperationResult } from "@/features/records/record-query.schema";

import { action, computed, makeObservable, observable, runInAction, toJS } from "mobx";

import { channelClass } from "@/features/records/record-identity-provider";
import { normalizeChannelValue } from "@/features/records/channel-value";
import { getRecordAction } from "../../records/actions";
import { getIdentityRecordChoicesAction } from "../actions";

import { mutateRecordConfirmed } from "@/app/components/passkeys/mutate-record-confirmed";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { Debouncer } from "@/core/utils/debounce";
import { isHandleProvider } from "@/features/records/record-identity-provider";
import { actionData } from "@/core/utils/action-data";

type ActionOutcome = { ok: boolean; pending?: boolean };

function identityInput(row: RecordIdentityInput): RecordIdentityInput {
  return {
    provider: row.provider,
    value: row.value,
    messagingId: row.messagingId,
    displayName: row.displayName,
    profileUrl: row.profileUrl,
  };
}

export class ThreadParticipantsStore extends BaseStore {
  isOpen = false;
  activeIdentifier: string | null = null;
  query = "";
  results: RecordIdentityReference[] = [];
  createTypes: IdentityRecordCreateChoice[] = [];
  schemaRevision = 0;
  pendingOperationId: string | null = null;
  isLoading = false;
  searchError = false;
  pending = false;
  canManageRecords = false;

  private retryMutation: { key: string; input: MutateRecordInput } | null = null;
  private threadId = "";
  private debouncer = new Debouncer();
  private searchGeneration = 0;
  private sessionGeneration = 0;
  private bindingGeneration = 0;

  constructor(rootStore: RootStore) {
    super(rootStore);
    makeObservable(this, {
      isOpen: observable,
      activeIdentifier: observable,
      query: observable,
      results: observable,
      createTypes: observable,
      pendingOperationId: observable,
      operationCompleted: action,
      isLoading: observable,
      searchError: observable,
      pending: observable,
      canManageRecords: observable,
      operationStopped: action,
      isSearching: computed,
      showCreate: computed,
      bind: action,
      setOpen: action,
      startLink: action,
      backToList: action,
      setQuery: action,
      retrySearch: action,
      link: action,
      createAndAssign: action,
      unlink: action,
    });
  }

  get isSearching(): boolean {
    return this.activeIdentifier !== null;
  }

  get showCreate(): boolean {
    return (
      this.createTypes.length > 0 &&
      this.query.trim().length > 0 &&
      !this.isLoading &&
      !this.searchError &&
      this.results.length === 0
    );
  }

  bind = (threadId: string) => {
    this.sessionGeneration += 1;
    this.bindingGeneration += 1;
    this.threadId = threadId;
    this.isOpen = false;
    this.pending = false;
    this.pendingOperationId = null;
    this.retryMutation = null;
    this.reset();
    this.canManageRecords = false;
    void this.loadCapabilities(threadId);
  };

  setOpen = (next: boolean) => {
    if (next !== this.isOpen) {
      this.sessionGeneration += 1;
      this.pending = false;
      this.retryMutation = null;
    }
    this.isOpen = next;
    this.reset();
    if (!next) void this.rootStore.messagingThreadDetailStore.refresh().catch(reportApplicationError);
  };

  startLink = (identifier: string) => {
    this.sessionGeneration += 1;
    this.pending = false;
    this.retryMutation = null;
    this.activeIdentifier = identifier;
    this.query = "";
    this.results = [];
    this.searchError = false;
    void this.refresh();
  };

  backToList = () => {
    this.sessionGeneration += 1;
    this.pending = false;
    this.retryMutation = null;
    this.activeIdentifier = null;
    this.query = "";
    this.results = [];
    this.createTypes = [];
    this.isLoading = false;
    this.searchError = false;
    this.searchGeneration += 1;
    this.debouncer.cancel();
  };

  setQuery = (value: string) => {
    this.query = value;
    this.isLoading = true;
    this.searchError = false;
    this.searchGeneration += 1;
    this.debouncer.run(() => void this.refresh());
  };

  retrySearch = async (): Promise<void> => {
    this.searchError = false;
    await this.refresh();
  };

  link = async (identifier: string, reference: RecordRef): Promise<void> => {
    const ref = { typeId: reference.typeId, recordId: reference.recordId };
    const linked = this.identifierInputFor(identifier);
    if (!linked) return;
    await this.mutate((session) =>
      this.executeMutation(session, `link:${JSON.stringify([ref, linked])}`, async () => {
        const loaded = await getRecordAction(toJS(ref));
        if (!loaded.ok) {
          notifyIfWorkspaceChanged(loaded);
          return null;
        }
        const previous = loaded.data.identities?.map(identityInput) ?? [];
        if (
          !previous.some(
            (row) =>
              channelClass(row.provider) === channelClass(linked.provider) &&
              (row.value === linked.value || (linked.messagingId && row.messagingId === linked.messagingId)),
          )
        )
          previous.push(linked);
        return {
          expectedRevision: loaded.data.schemaRevision,
          idempotencyKey: crypto.randomUUID(),
          mutation: { action: "update", ref, expectedVersion: loaded.data.version, fields: [], identities: previous },
        };
      }),
    );
  };

  unlink = async (identifier: string, reference: RecordRef): Promise<void> => {
    const thread = this.rootStore.messagingThreadDetailStore.thread;
    const association = thread?.participants
      .find((participant) => participant.identifier === identifier)
      ?.records.find((record) => record.ref.typeId === reference.typeId && record.ref.recordId === reference.recordId);
    if (!thread || !association) return;
    const ref = { typeId: reference.typeId, recordId: reference.recordId };
    await this.mutate((session) =>
      this.executeMutation(session, `unlink:${JSON.stringify([ref, thread.provider, identifier])}`, async () => {
        const loaded = await getRecordAction(toJS(ref));
        if (!loaded.ok) {
          notifyIfWorkspaceChanged(loaded);
          return null;
        }
        const normalized = normalizeChannelValue(thread.provider, identifier) ?? identifier;
        const identities =
          loaded.data.identities
            ?.filter(
              (row) =>
                !(
                  row.id === association.identityId ||
                  (channelClass(row.provider) === channelClass(thread.provider) &&
                    (row.value === normalized || row.messagingId === identifier))
                ),
            )
            .map(identityInput) ?? [];
        return {
          expectedRevision: loaded.data.schemaRevision,
          idempotencyKey: crypto.randomUUID(),
          mutation: { action: "update", ref, expectedVersion: loaded.data.version, fields: [], identities },
        };
      }),
    );
  };

  createAndAssign = async (identifier: string, name: string, typeId?: string): Promise<void> => {
    const trimmed = name.trim();
    const linked = this.identifierInputFor(identifier);
    const choice = typeId
      ? this.createTypes.find((type) => type.typeId === typeId)
      : this.createTypes.length === 1
        ? this.createTypes[0]
        : null;
    if (!trimmed || !linked || !choice) return;
    await this.mutate((session) =>
      this.executeMutation(session, `create:${JSON.stringify([choice.typeId, trimmed, linked])}`, () => {
        const [first, ...rest] = trimmed.split(/\s+/);
        return Promise.resolve({
          expectedRevision: this.schemaRevision,
          idempotencyKey: crypto.randomUUID(),
          mutation: {
            action: "create",
            typeId: choice.typeId,
            assignedUserIds: this.rootStore.userStore.user ? [this.rootStore.userStore.user.id] : [],
            fields: choice.nameFieldIds.map((fieldId, index) => ({
              fieldId,
              value: {
                kind: "text",
                value: choice.nameFieldIds.length === 1 ? trimmed : index === 0 ? first : rest.join(" "),
              },
            })),
            identities: [linked],
          },
        });
      }),
    );
  };

  operationCompleted = async () => {
    runInAction(() => {
      this.pendingOperationId = null;
    });
    await this.rootStore.messagingThreadDetailStore.refresh();
    await this.rootStore.recordWorkspaceStore.invalidate();
  };

  operationStopped = () => {
    this.pendingOperationId = null;
  };

  private async loadCapabilities(threadId: string) {
    const binding = this.bindingGeneration;
    try {
      const result = await actionData(getIdentityRecordChoicesAction(""));
      runInAction(() => {
        if (this.threadId === threadId && binding === this.bindingGeneration) this.canManageRecords = result.canManage;
      });
    } catch (error) {
      reportApplicationError(error);
    }
  }

  private async executeMutation(
    session: number,
    key: string,
    prepare: () => Promise<MutateRecordInput | null>,
  ): Promise<ActionOutcome> {
    const actor = this.rootStore.userStore.user;
    const scopedKey = JSON.stringify([actor?.companyId, actor?.id, key]);
    let request = this.retryMutation;
    if (request?.key !== scopedKey) {
      const input = await prepare();
      if (!input || session !== this.sessionGeneration) return { ok: false };
      request = { key: scopedKey, input };
      this.retryMutation = request;
    }
    if (session !== this.sessionGeneration) return { ok: false };
    const result = await mutateRecordConfirmed(this.rootStore, toJS(request.input));
    if (session === this.sessionGeneration && this.retryMutation === request) this.retryMutation = null;
    if (notifyIfWorkspaceChanged(result)) return { ok: false };
    return result.ok ? this.acceptOperation(result.data, session) : { ok: false };
  }

  private acceptOperation(result: RecordOperationResult, session: number): ActionOutcome {
    if (result.status === "pending" && session === this.sessionGeneration) {
      runInAction(() => {
        this.pendingOperationId = result.operationId;
      });
    }
    return { ok: true, pending: result.status === "pending" };
  }

  private identifierInputFor(identifier: string): RecordIdentityInput | null {
    const thread = this.rootStore.messagingThreadDetailStore.thread;
    if (!thread) return null;
    const participant = thread.participants.find((p) => p.identifier === identifier) ?? null;
    const raw = isHandleProvider(thread.provider) && participant?.profileUrl ? participant.profileUrl : identifier;
    const value =
      normalizeChannelValue(thread.provider, raw) ?? (isHandleProvider(thread.provider) ? identifier.trim() : null);
    if (!value) return null;
    return {
      provider: thread.provider,
      value,
      messagingId: isHandleProvider(thread.provider) ? identifier : undefined,
      displayName: participant?.displayName ?? undefined,
      profileUrl: participant?.profileUrl ?? undefined,
    };
  }

  private mutate = async (run: (session: number) => Promise<ActionOutcome>): Promise<void> => {
    if (this.pending || this.pendingOperationId) return;
    const session = this.sessionGeneration;
    runInAction(() => {
      this.pending = true;
    });
    let succeeded = false;
    try {
      const result = await run(session);
      succeeded = result.ok;
      if (succeeded && !result.pending) {
        if (session === this.sessionGeneration) await this.operationCompleted().catch(reportApplicationError);
        else await this.rootStore.recordWorkspaceStore.invalidate().catch(reportApplicationError);
      }
    } catch (error) {
      notifyIfWorkspaceChanged(error);
      succeeded = false;
    } finally {
      if (session === this.sessionGeneration) {
        runInAction(() => {
          this.pending = false;
          if (succeeded) this.reset();
        });
        if (!succeeded) this.toastError("Inbox.participants.linkUpdateFailed");
      }
    }
  };

  private reset() {
    this.activeIdentifier = null;
    this.query = "";
    this.results = [];
    this.createTypes = [];
    this.isLoading = false;
    this.searchError = false;
    this.searchGeneration += 1;
    this.debouncer.cancel();
  }

  private refresh = async (): Promise<void> => {
    if (this.activeIdentifier === null) return;
    const requestedIdentifier = this.activeIdentifier;
    const requestedQuery = this.query;
    const generation = ++this.searchGeneration;
    const isCurrent = () =>
      generation === this.searchGeneration &&
      this.activeIdentifier === requestedIdentifier &&
      this.query === requestedQuery;

    runInAction(() => {
      this.isLoading = true;
      this.searchError = false;
    });

    try {
      const result = await actionData(getIdentityRecordChoicesAction(requestedQuery));
      runInAction(() => {
        if (!isCurrent()) return;
        const linked =
          this.rootStore.messagingThreadDetailStore.thread?.participants.find(
            (participant) => participant.identifier === requestedIdentifier,
          )?.records ?? [];
        this.results = result.records.filter(
          (record) =>
            !linked.some(
              (existing) => existing.ref.typeId === record.ref.typeId && existing.ref.recordId === record.ref.recordId,
            ),
        );
        this.createTypes = result.createTypes;
        this.schemaRevision = result.schemaRevision;
      });
    } catch {
      runInAction(() => {
        if (isCurrent()) this.searchError = true;
      });
    } finally {
      runInAction(() => {
        if (isCurrent()) this.isLoading = false;
      });
    }
  };
}
