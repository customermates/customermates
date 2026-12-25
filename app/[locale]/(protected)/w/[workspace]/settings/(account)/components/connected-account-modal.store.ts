import type { RootStore } from "@/core/stores/root.store";

import { ConnectedAccountStatus, MessagingProvider, Resource } from "@/generated/prisma";

import { BaseModalStore } from "@/core/base/base-modal.store";

import type { ConnectedAccountDto } from "@/ee/messaging/messaging.schema";
import { makeObservable, override as mobxOverride } from "mobx";

import { defaultEmailSettings } from "@/ee/messaging/email-settings";
import { AccountSignatureStore } from "./account-signature.store";

export class ConnectedAccountModalStore extends BaseModalStore<ConnectedAccountDto> {
  public readonly signatureStore: AccountSignatureStore;
  private readonly folderChoices = new Map<string, { running: number; storedIds: string[] }>();

  constructor(rootStore: RootStore) {
    super(
      rootStore,
      {
        id: "",
        provider: MessagingProvider.mail,
        status: ConnectedAccountStatus.connecting,
        hasMessaging: false,
        hasCalendar: false,
        emailAddress: null,
        displayName: null,
        shared: false,
        syncing: false,
        lastSyncedAt: null,
        createdAt: new Date(),
        owner: { userId: "", firstName: "", lastName: "", avatarUrl: null },
        isOwner: false,
        folders: [],
        selectedFolderIds: [],
        foldersSyncedAt: null,
        linkedinProducts: [],
        signature: null,
        emailSettings: defaultEmailSettings(),
        signatureHtml: null,
      },
      Resource.inboxMessages,
    );

    this.signatureStore = new AccountSignatureStore(rootStore);
    makeObservable(this, {
      hasUnsavedChanges: mobxOverride,
    });
  }

  override get hasUnsavedChanges(): boolean {
    return (
      super.hasUnsavedChanges ||
      (this.signatureStore.accountId === this.form.id && this.signatureStore.hasUnsavedChanges)
    );
  }

  toggleVisibility = async (shared: boolean): Promise<void> => {
    const updated = await this.rootStore.connectedAccountsStore.setVisibility(this.form.id, shared);
    if (updated) this.onInitOrRefresh(updated);
  };

  toggleFolder = async (folderId: string, on: boolean): Promise<void> => {
    const accountId = this.form.id;
    const choices = this.folderChoices.get(accountId) ?? { running: 0, storedIds: this.form.selectedFolderIds };
    this.folderChoices.set(accountId, choices);
    choices.running += 1;

    const next = new Set(this.form.selectedFolderIds);
    if (on) next.add(folderId);
    else next.delete(folderId);

    const selectedFolderIds = [...next];
    this.onInitOrRefresh({ ...this.form, selectedFolderIds });

    let updated: ConnectedAccountDto | null = null;
    try {
      updated = await this.rootStore.connectedAccountsStore.setSelectedFolders(accountId, selectedFolderIds);
      if (updated) choices.storedIds = updated.selectedFolderIds;
    } finally {
      choices.running -= 1;
      if (choices.running === 0) {
        this.folderChoices.delete(accountId);
        if (this.form.id === accountId)
          this.onInitOrRefresh({ ...(updated ?? this.form), selectedFolderIds: choices.storedIds });
      }
    }
  };

  protected override prepareToClose(): boolean {
    this.signatureStore.resetSession();
    return true;
  }
}
