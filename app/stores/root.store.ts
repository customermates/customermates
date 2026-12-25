import type { AppMode } from "@/core/config/environment";
import type { BaseModalStore } from "@/core/base/base-modal.store";
import type { PublicFormTabActions } from "@/components/public-form/public-form-tab.store";

import { CompanyInviteModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/company-invite/company-invite-modal.store";
import { InviteByEmailStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/company-invite/invite-by-email.store";
import { IncomingWebhookModalStore } from "@/components/incoming-webhook/incoming-webhook-modal.store";
import { IncomingWebhooksStore } from "@/components/incoming-webhook/incoming-webhooks.store";
import { AgentRunnerModalStore } from "@/components/agent-runners/agent-runner-modal.store";
import { AgentRunnersStore } from "@/components/agent-runners/agent-runners.store";
import { SidebarLayoutStore } from "@/app/components/navigation/sidebar-layout.store";
import { AddPickerStore } from "@/app/components/navigation/add-picker.store";
import { ViewPickerStore } from "@/components/data-view/views/view-picker.store";
import { KeyboardShortcutsStore } from "@/app/components/keyboard-shortcuts/keyboard-shortcuts.store";
import { FeedbackModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/feedback/feedback-modal.store";
import { RoleModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/role/role-modal.store";
import { RolesStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/role/roles.store";
import { SubscriptionStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/subscription/subscription.store";
import { UserModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/user/user-modal.store";
import { UsersStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/user/users.store";
import { WebhookDeliveriesStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhook-deliveries.store";
import { WebhookDeliveryModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhook-delivery-modal.store";
import { WebhookModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhook-modal.store";
import { WebhooksStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhooks.store";
import { WorkspaceGeneralStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/general/workspace-general.store";
import { WidgetModalStore } from "@/app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-modal.store";
import { WidgetsStore } from "@/app/[locale]/(protected)/w/[workspace]/dashboard/components/widgets.store";
import { MessagingThreadDetailStore } from "@/app/[locale]/(protected)/w/[workspace]/inbox/components/messaging-thread-detail.store";
import { MessagingThreadsStore } from "@/app/[locale]/(protected)/w/[workspace]/inbox/components/messaging-threads.store";
import { ThreadComposeStore } from "@/app/[locale]/(protected)/w/[workspace]/inbox/components/thread-compose.store";
import { ThreadParticipantsStore } from "@/app/[locale]/(protected)/w/[workspace]/inbox/components/thread-participants.store";
import { DraftReviewStore } from "@/app/[locale]/(protected)/w/[workspace]/inbox/components/draft-review.store";
import { LegalUpdateStore } from "@/app/[locale]/(protected)/legal-update/components/legal-update.store";
import { OnboardingWizardStore } from "@/app/[locale]/(protected)/onboarding/wizard/components/onboarding-wizard.store";
import { StepProfileStore } from "@/app/[locale]/(protected)/onboarding/wizard/components/step-profile.store";
import { WorkspaceSetupStore } from "@/app/[locale]/(protected)/onboarding/wizard/components/setup/workspace-setup.store";
import { OperatorAuditStore } from "@/app/[locale]/(protected)/operator/components/audit/operator-audit.store";
import { OperatorUsersStore } from "@/app/[locale]/(protected)/operator/components/users/operator-users.store";
import { OperatorWorkspacesStore } from "@/app/[locale]/(protected)/operator/components/workspaces/operator-workspaces.store";
import { ApiKeyModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/api-key-modal.store";
import { ApiKeysStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/api-keys.store";
import { ConnectedAppsStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-apps.store";
import { ConnectUpsellModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connect-upsell-modal.store";
import { ConnectedAccountModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-account-modal.store";
import { ConnectedAccountsStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts.store";
import { ProfileSettingsStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/profile-settings.store";
import { UserStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/user.store";
import { RoutineModalStore } from "@/app/[locale]/(protected)/w/[workspace]/routines/components/routine-modal.store";
import { AutomationBuilderStore } from "@/app/[locale]/(protected)/w/[workspace]/automations/components/automation-builder.store";
import { AutomationsStore } from "@/app/[locale]/(protected)/w/[workspace]/automations/components/automations.store";
import { TrashStore } from "@/app/[locale]/(protected)/w/[workspace]/trash/components/trash.store";
import { NotificationsStore } from "@/app/[locale]/(protected)/w/[workspace]/notifications/components/notifications.store";
import { SubscriptionExpiredStore } from "@/app/[locale]/(protected)/w/[workspace]/subscription-expired/components/subscription-expired.store";
import { ForgotPasswordStore } from "@/app/[locale]/(public)/auth/forgot-password/forgot-password.store";
import { McpConsentStore } from "@/app/[locale]/(public)/auth/mcp-consent/mcp-consent.store";
import { ResetPasswordStore } from "@/app/[locale]/(public)/auth/reset-password/reset-password.store";
import { GlobalSearchModalStore } from "@/app/components/command-palette/global-search-modal.store";
import { LayoutStore } from "@/components/layout/layout.store";
import { DeleteConfirmationModalStore } from "@/components/modal/delete-confirmation-modal.store";
import { LoadingOverlayStore } from "@/components/shared/loading-overlay.store";
import { IntlStore } from "@/core/stores/intl.store";
import { LocaleStore } from "@/core/stores/locale.store";
import { TimelineDetailModalStore } from "@/components/activities/timeline-detail-modal.store";
import { RecordWorkspaceStore } from "./record-workspace.store";
import { WikiPageStore } from "@/app/[locale]/(protected)/w/[workspace]/wiki/components/wiki-page.store";
import { CreateWorkspaceModalStore } from "@/app/components/workspaces/create-workspace-modal.store";
import { ScheduleMeetingModalStore } from "@/app/components/schedule-meeting/schedule-meeting-modal.store";
import { BookingLinkModalStore } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/components/booking-link-modal.store";
import { WorkspacesStore } from "@/app/components/workspaces/workspaces.store";

import { AgentKeyModalStore } from "@/components/agent-keys/agent-key-modal.store";
import { AgentKeysStore } from "@/components/agent-keys/agent-keys.store";
import { AgentRunsStore } from "@/components/agent-jobs/agent-runs.store";
import { AgentChatStore } from "@/app/components/agent-chat/agent-chat.store";
import { AgentUiControlStore } from "@/app/components/agent-chat/agent-ui-control.store";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import {
  getAgentJobAction,
  getAgentJobsAction,
} from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/agent-job-actions";
import {
  deleteAgentProviderKeyAction,
  refreshAgentProviderKeysAction,
  saveAgentProviderKeyAction,
  testAgentProviderKeyAction,
} from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/agent-key-actions";
import {
  createAgentRunnerAction,
  refreshAgentRunnersAction,
  revokeAgentRunnerAction,
  updateAgentRunnerAction,
} from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/agent-runner-actions";
import {
  getIncomingWebhooksAction,
  manageIncomingWebhookAction,
} from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/incoming-webhook-actions";
import {
  deleteDataViewAction,
  getDataViewShareOptionsAction,
  getFormAutomationRulesAction,
  getPublicFormEditorAction,
  hideSharedDataViewAction,
  managePublicLinkAction,
  saveDataViewStateAction,
  selectDataViewAction,
  shareDataViewAction,
  upsertDataViewAction,
  upsertP13nAction,
  upsertPublicFormAction,
} from "@/app/actions";
import {
  getCalendarsAction,
  getConnectedAccountsAction,
  getMessagingFilterOptionsAction,
  resolveCalendarOptionsAction,
} from "@/app/[locale]/(protected)/actions";
import {
  getOperatorWorkspacesAction,
  getOperatorWorkspaceTagsAction,
} from "@/app/[locale]/(protected)/operator/actions";
import {
  getIdentityRecordChoicesAction,
  getMessagingThreadAction,
  getMessagingThreadsAction,
} from "@/app/[locale]/(protected)/w/[workspace]/inbox/actions";
import {
  cancelRecordOperationAction,
  getRecordActivityPresentationAction,
  getRecordActivitiesAction,
  getRecordChoicesAction,
  getRecordNavigationAction,
  getRecordOperationAction,
  getRecordPresentationAction,
  getTrashedRecordActivitiesAction,
  resumeRecordOperationAction,
} from "@/app/[locale]/(protected)/w/[workspace]/records/actions";
import { createApiKeyAction } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/actions";
import {
  getUsersAction,
  getWebhooksAction,
  resolveUserOptionsAction,
  resolveWebhookOptionsAction,
} from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions";
import { getWikiHomepageSetupStateAction } from "@/app/[locale]/(protected)/w/[workspace]/wiki/actions";
import { resolveSearchReferencesAction } from "@/app/components/global-search/actions";

type ComposedRootStore = RootStore;

declare module "@/core/stores/root.store" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- registers the composed root store as the core RootStore type
  interface RootStore extends ComposedRootStore {}
}

export class RootStore {
  private readonly modalStores = new Set<BaseModalStore<any>>();
  public readonly navigationGuard = new NavigationGuardController();
  public readonly apiKeyActions = { createApiKeyAction };
  public readonly dataViewActions = {
    deleteDataViewAction,
    getDataViewShareOptionsAction,
    hideSharedDataViewAction,
    managePublicLinkAction,
    saveDataViewStateAction,
    selectDataViewAction,
    shareDataViewAction,
    upsertDataViewAction,
  };
  public readonly filterOptionActions = {
    getCalendarsAction,
    getConnectedAccountsAction,
    getIdentityRecordChoicesAction,
    getMessagingFilterOptionsAction,
    getMessagingThreadAction,
    getMessagingThreadsAction,
    getOperatorWorkspacesAction,
    getOperatorWorkspaceTagsAction,
    getRecordNavigationAction,
    getUsersAction,
    getWebhooksAction,
    resolveCalendarOptionsAction,
    resolveSearchReferencesAction,
    resolveUserOptionsAction,
    resolveWebhookOptionsAction,
  };
  public readonly p13nActions = { upsertP13nAction };
  public readonly publicFormActions: PublicFormTabActions = {
    loadEditor: (typeId) => getPublicFormEditorAction({ typeId }),
    save: (input) => upsertPublicFormAction(input),
    loadRules: () => getFormAutomationRulesAction(),
  };
  public readonly recordActions = {
    cancelRecordOperationAction,
    getRecordChoicesAction,
    getRecordOperationAction,
    getRecordPresentationAction,
    resumeRecordOperationAction,
  };
  public readonly recordActivityActions = {
    getRecordActivitiesAction,
    getRecordActivityPresentationAction,
    getTrashedRecordActivitiesAction,
  };
  public readonly agentKeyActions = {
    deleteAgentProviderKeyAction,
    refreshAgentProviderKeysAction,
    saveAgentProviderKeyAction,
    testAgentProviderKeyAction,
  };
  public readonly agentJobActions = { getAgentJobAction, getAgentJobsAction };
  public readonly agentRunnerActions = {
    createAgentRunnerAction,
    refreshAgentRunnersAction,
    revokeAgentRunnerAction,
    updateAgentRunnerAction,
  };
  public readonly incomingWebhookActions = { getIncomingWebhooksAction, manageIncomingWebhookAction };
  public readonly wikiActions = { getWikiHomepageSetupStateAction };

  private _apiKeysStore?: ApiKeysStore;
  private _connectedAppsStore?: ConnectedAppsStore;
  private _agentKeysStore?: AgentKeysStore;
  private _agentRunsStore?: AgentRunsStore;
  private _connectedAccountsStore?: ConnectedAccountsStore;
  private _connectedAccountModalStore?: ConnectedAccountModalStore;
  private _connectUpsellModalStore?: ConnectUpsellModalStore;
  private _messagingThreadsStore?: MessagingThreadsStore;
  private _messagingThreadDetailStore?: MessagingThreadDetailStore;
  private _threadComposeStore?: ThreadComposeStore;
  private _threadParticipantsStore?: ThreadParticipantsStore;
  private _draftReviewStore?: DraftReviewStore;
  private _intlStore?: IntlStore;
  private _layoutStore?: LayoutStore;
  private _loadingOverlayStore?: LoadingOverlayStore;
  private _localeStore?: LocaleStore;
  private _rolesStore?: RolesStore;
  private _userStore?: UserStore;
  private _usersStore?: UsersStore;
  private _webhookDeliveriesStore?: WebhookDeliveriesStore;
  private _webhooksStore?: WebhooksStore;
  private _incomingWebhooksStore?: IncomingWebhooksStore;
  private _agentRunnersStore?: AgentRunnersStore;
  private _agentRunnerModalStore?: AgentRunnerModalStore;
  private _automationsStore?: AutomationsStore;
  private _automationBuilderStore?: AutomationBuilderStore;
  private _trashStore?: TrashStore;
  private _notificationsStore?: NotificationsStore;
  private _widgetsGridStore?: WidgetsStore;
  private _operatorUsersStore?: OperatorUsersStore;
  private _operatorAuditStore?: OperatorAuditStore;
  private _operatorWorkspacesStore?: OperatorWorkspacesStore;
  private _sidebarLayoutStore?: SidebarLayoutStore;
  private _addPickerStore?: AddPickerStore;
  private _viewPickerStore?: ViewPickerStore;
  private _keyboardShortcutsStore?: KeyboardShortcutsStore;
  private _forgotPasswordStore?: ForgotPasswordStore;
  private _mcpConsentStore?: McpConsentStore;
  private _inviteByEmailStore?: InviteByEmailStore;
  private _stepProfileStore?: StepProfileStore;
  private _onboardingWizardStore?: OnboardingWizardStore;
  private _workspaceSetupStore?: WorkspaceSetupStore;
  private _resetPasswordStore?: ResetPasswordStore;
  private _wikiPageStore?: WikiPageStore;
  private _subscriptionStore?: SubscriptionStore;
  private _subscriptionExpiredStore?: SubscriptionExpiredStore;
  private _legalUpdateStore?: LegalUpdateStore;
  private _profileSettingsStore?: ProfileSettingsStore;
  private _workspacesStore?: WorkspacesStore;
  private _workspaceGeneralStore?: WorkspaceGeneralStore;

  private _companyInviteModalStore?: CompanyInviteModalStore;
  private _createWorkspaceModalStore?: CreateWorkspaceModalStore;
  private _scheduleMeetingModalStore?: ScheduleMeetingModalStore;
  private _bookingLinkModalStore?: BookingLinkModalStore;
  private _createApiKeyModalStore?: ApiKeyModalStore;
  private _agentKeyModalStore?: AgentKeyModalStore;
  private _deleteConfirmationModalStore?: DeleteConfirmationModalStore;
  private _globalSearchModalStore?: GlobalSearchModalStore;
  private _recordWorkspaceStore?: RecordWorkspaceStore;
  private _roleModalStore?: RoleModalStore;
  private _userModalStore?: UserModalStore;
  private _webhookDeliveryModalStore?: WebhookDeliveryModalStore;
  private _webhookModalStore?: WebhookModalStore;
  private _incomingWebhookModalStore?: IncomingWebhookModalStore;
  private _routineModalStore?: RoutineModalStore;
  private _routineRunChatStore?: AgentChatStore;
  private _widgetModalStore?: WidgetModalStore;
  private _feedbackModalStore?: FeedbackModalStore;
  private _timelineDetailModalStore?: TimelineDetailModalStore;
  private _agentChatStore?: AgentChatStore;
  private _agentUiControlStore?: AgentUiControlStore;

  readonly appMode: AppMode;
  readonly agentChatEnabled: boolean;
  readonly addressLookupAvailable: boolean;

  constructor(appMode: AppMode, agentChatEnabled: boolean, addressLookupAvailable = false) {
    this.appMode = appMode;
    this.agentChatEnabled = agentChatEnabled;
    this.addressLookupAvailable = addressLookupAvailable;
  }

  get layoutStore() {
    return (this._layoutStore ??= new LayoutStore());
  }

  get wikiPageStore() {
    return (this._wikiPageStore ??= new WikiPageStore(this, null));
  }

  get userStore() {
    return (this._userStore ??= new UserStore(this));
  }

  get loadingOverlayStore() {
    return (this._loadingOverlayStore ??= new LoadingOverlayStore());
  }

  get intlStore() {
    return (this._intlStore ??= new IntlStore(this));
  }

  get localeStore() {
    return (this._localeStore ??= new LocaleStore(this));
  }

  get usersStore() {
    return (this._usersStore ??= new UsersStore(this));
  }

  get rolesStore() {
    return (this._rolesStore ??= new RolesStore(this));
  }

  get messagingThreadsStore() {
    return (this._messagingThreadsStore ??= new MessagingThreadsStore(this));
  }

  get messagingThreadDetailStore() {
    return (this._messagingThreadDetailStore ??= new MessagingThreadDetailStore(this));
  }

  get threadComposeStore() {
    return (this._threadComposeStore ??= new ThreadComposeStore(this));
  }

  get threadParticipantsStore() {
    return (this._threadParticipantsStore ??= new ThreadParticipantsStore(this));
  }

  get draftReviewStore() {
    return (this._draftReviewStore ??= new DraftReviewStore(this));
  }

  get widgetsStore() {
    return (this._widgetsGridStore ??= new WidgetsStore(this));
  }

  get profileSettingsStore() {
    return (this._profileSettingsStore ??= new ProfileSettingsStore(this));
  }

  get workspacesStore() {
    return (this._workspacesStore ??= new WorkspacesStore(this));
  }

  get createWorkspaceModalStore() {
    return (this._createWorkspaceModalStore ??= new CreateWorkspaceModalStore(this));
  }

  get scheduleMeetingModalStore() {
    return (this._scheduleMeetingModalStore ??= new ScheduleMeetingModalStore(this));
  }

  get bookingLinkModalStore() {
    return (this._bookingLinkModalStore ??= new BookingLinkModalStore(this));
  }

  get workspaceGeneralStore() {
    return (this._workspaceGeneralStore ??= new WorkspaceGeneralStore(this));
  }

  get apiKeyModalStore() {
    return (this._createApiKeyModalStore ??= new ApiKeyModalStore(this));
  }

  get apiKeysStore() {
    return (this._apiKeysStore ??= new ApiKeysStore(this));
  }

  get connectedAppsStore() {
    return (this._connectedAppsStore ??= new ConnectedAppsStore(this));
  }

  get agentKeyModalStore() {
    return (this._agentKeyModalStore ??= new AgentKeyModalStore(this));
  }

  get agentKeysStore() {
    return (this._agentKeysStore ??= new AgentKeysStore(this));
  }

  get agentRunsStore() {
    return (this._agentRunsStore ??= new AgentRunsStore(this));
  }

  get connectedAccountsStore() {
    return (this._connectedAccountsStore ??= new ConnectedAccountsStore(this));
  }

  get connectedAccountModalStore() {
    return (this._connectedAccountModalStore ??= new ConnectedAccountModalStore(this));
  }

  get connectUpsellModalStore() {
    return (this._connectUpsellModalStore ??= new ConnectUpsellModalStore(this));
  }

  get stepProfileStore() {
    return (this._stepProfileStore ??= new StepProfileStore(this));
  }

  get inviteByEmailStore() {
    return (this._inviteByEmailStore ??= new InviteByEmailStore(this));
  }

  get mcpConsentStore() {
    return (this._mcpConsentStore ??= new McpConsentStore(this));
  }

  get onboardingWizardStore() {
    return (this._onboardingWizardStore ??= new OnboardingWizardStore(this));
  }

  get workspaceSetupStore() {
    return (this._workspaceSetupStore ??= new WorkspaceSetupStore(this));
  }

  get agentChatStore() {
    return (this._agentChatStore ??= new AgentChatStore(this));
  }

  get agentUiControlStore() {
    return (this._agentUiControlStore ??= new AgentUiControlStore(this));
  }

  get sidebarLayoutStore() {
    return (this._sidebarLayoutStore ??= new SidebarLayoutStore(this));
  }

  get addPickerStore() {
    return (this._addPickerStore ??= new AddPickerStore(this));
  }

  get viewPickerStore() {
    return (this._viewPickerStore ??= new ViewPickerStore(this));
  }

  get keyboardShortcutsStore() {
    return (this._keyboardShortcutsStore ??= new KeyboardShortcutsStore(this));
  }

  get forgotPasswordStore() {
    return (this._forgotPasswordStore ??= new ForgotPasswordStore(this));
  }

  get resetPasswordStore() {
    return (this._resetPasswordStore ??= new ResetPasswordStore(this));
  }

  get subscriptionStore() {
    return (this._subscriptionStore ??= new SubscriptionStore(this));
  }

  get subscriptionExpiredStore() {
    return (this._subscriptionExpiredStore ??= new SubscriptionExpiredStore(this));
  }

  get legalUpdateStore() {
    return (this._legalUpdateStore ??= new LegalUpdateStore(this));
  }

  get userModalStore() {
    return (this._userModalStore ??= new UserModalStore(this));
  }

  get companyInviteModalStore() {
    return (this._companyInviteModalStore ??= new CompanyInviteModalStore(this));
  }

  get roleModalStore() {
    return (this._roleModalStore ??= new RoleModalStore(this));
  }

  get deleteConfirmationModalStore() {
    return (this._deleteConfirmationModalStore ??= new DeleteConfirmationModalStore(this));
  }

  get widgetModalStore() {
    return (this._widgetModalStore ??= new WidgetModalStore(this));
  }

  get globalSearchModalStore() {
    return (this._globalSearchModalStore ??= new GlobalSearchModalStore(this));
  }
  get recordWorkspaceStore() {
    return (this._recordWorkspaceStore ??= new RecordWorkspaceStore(this));
  }

  get routineModalStore() {
    return (this._routineModalStore ??= new RoutineModalStore(this));
  }

  get routineRunChatStore() {
    return (this._routineRunChatStore ??= new AgentChatStore(this, {
      persistOpenState: false,
      surface: "routine",
    }));
  }

  get automationsStore() {
    return (this._automationsStore ??= new AutomationsStore(this));
  }

  get automationBuilderStore() {
    return (this._automationBuilderStore ??= new AutomationBuilderStore(this));
  }

  get trashStore() {
    return (this._trashStore ??= new TrashStore(this));
  }

  get notificationsStore() {
    return (this._notificationsStore ??= new NotificationsStore(this));
  }

  get webhookModalStore() {
    return (this._webhookModalStore ??= new WebhookModalStore(this));
  }

  get webhooksStore() {
    return (this._webhooksStore ??= new WebhooksStore(this));
  }

  get incomingWebhookModalStore() {
    return (this._incomingWebhookModalStore ??= new IncomingWebhookModalStore(this));
  }

  get incomingWebhooksStore() {
    return (this._incomingWebhooksStore ??= new IncomingWebhooksStore(this));
  }

  get agentRunnersStore() {
    return (this._agentRunnersStore ??= new AgentRunnersStore(this));
  }

  get agentRunnerModalStore() {
    return (this._agentRunnerModalStore ??= new AgentRunnerModalStore(this));
  }

  get webhookDeliveriesStore() {
    return (this._webhookDeliveriesStore ??= new WebhookDeliveriesStore(this));
  }

  get webhookDeliveryModalStore() {
    return (this._webhookDeliveryModalStore ??= new WebhookDeliveryModalStore(this));
  }

  get operatorUsersStore() {
    return (this._operatorUsersStore ??= new OperatorUsersStore(this));
  }

  get operatorWorkspacesStore() {
    return (this._operatorWorkspacesStore ??= new OperatorWorkspacesStore(this));
  }

  get operatorAuditStore() {
    return (this._operatorAuditStore ??= new OperatorAuditStore(this));
  }

  get feedbackModalStore() {
    return (this._feedbackModalStore ??= new FeedbackModalStore(this));
  }

  get timelineDetailModalStore() {
    return (this._timelineDetailModalStore ??= new TimelineDetailModalStore(this));
  }

  registerModalStore = (modalStore: BaseModalStore<any>) => {
    this.modalStores.add(modalStore);
  };

  unregisterModalStore = (modalStore: BaseModalStore<any>) => {
    this.modalStores.delete(modalStore);
  };

  closeAllModals = () => {
    this._recordWorkspaceStore?.close();
    this.modalStores.forEach((modalStore) => {
      if (modalStore.isOpen) modalStore.close();
    });
  };
}
