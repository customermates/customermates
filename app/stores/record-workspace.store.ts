import { action, makeObservable, observable, reaction, runInAction, toJS } from "mobx";
import type { RootStore } from "./root.store";
import type { NavigationGuardState } from "@/core/stores/navigation-guard.controller";
import type { RecordNavigation } from "@/features/records/record-navigation.schema";
import type { RecordDto, RecordRef, RecordScalar } from "@/features/records/record-model.schema";
import type { RecordEditorContext } from "@/features/records/get-record-editor.interactor";
import type {
  RecordDraft,
  ReplacedRecordVersion,
} from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-editor.store";
import { RecordEditorStore } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-editor.store";
import {
  getRecordEditorAction,
  getRecordNavigationAction,
} from "@/app/[locale]/(protected)/w/[workspace]/records/actions";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { RecordDetailLayoutResult } from "@/features/records/record-detail-layout.schema";
import { RecordDetailLayoutStore, type RecordDetailLayoutNotifications } from "./record-detail-layout.store";
import { toast } from "sonner";
import { handOffSheet } from "@/components/ui/overlay-contract";
import { actionData } from "@/core/utils/action-data";
import type { LinkedRecordsSelection } from "@/components/records/linked-records-drawer";

type RecordDraftHandoff = {
  presentation: RecordEditorContext;
  record: RecordDto;
  savedState: RecordDraft;
  form: RecordDraft;
};

export type QueuedRecordDraftHandoff = { key: string; actorScope: string | null; draft: RecordDraftHandoff };

type RecordListener = { refresh: () => Promise<void>; replaced?: (version: ReplacedRecordVersion) => void };

const recordKey = (ref: RecordRef) => `${ref.typeId}:${ref.recordId}`;

export class RecordWorkspaceStore {
  navigation: RecordNavigation | null = null;
  navigationRefreshFailed = false;
  editor: RecordEditorStore | null = null;
  linkedRecords: LinkedRecordsSelection | null = null;
  isOpening = false;
  accessDenied = false;
  hasInvalidated = false;
  private opening = 0;
  private navigationRequest = 0;
  private listeners = new Set<RecordListener>();
  private readyRoutes = observable.map<string, number>();
  private detailLayouts = new Map<string, RecordDetailLayoutStore>();
  private draftHandoff: QueuedRecordDraftHandoff | null = null;
  private draftHandoffGuard: NavigationGuardState | null = null;
  private pageEditor: {
    editor: RecordEditorStore;
    actorScope: string | null;
  } | null = null;

  constructor(private root: RootStore) {
    makeObservable(this, {
      navigation: observable.ref,
      navigationRefreshFailed: observable,
      editor: observable.ref,
      linkedRecords: observable.ref,
      isOpening: observable,
      accessDenied: observable,
      setNavigation: action,
      setEditor: action,
      openLinkedRecords: action,
      closeLinkedRecords: action,
      setOpening: action,
      close: action,
      registerRoute: action,
    });
    reaction(
      () => this.actorScope,
      () => {
        for (const layout of this.detailLayouts.values()) {
          layout.dispose();
          this.root.navigationGuard.unregister(layout);
        }
        this.detailLayouts.clear();
        this.clearDraftHandoff();
        this.pageEditor = null;
        this.closeLinkedRecords();
        this.close();
        this.setEditor(null);
        this.setNavigation(null);
        this.navigationRequest += 1;
      },
    );
  }

  get activeEditor(): RecordEditorStore | null {
    if (this.editor?.isOpen && this.editor.record) return this.editor;
    const page = this.pageEditor;
    return page && page.actorScope === this.actorScope && page.editor.record ? page.editor : null;
  }

  private get actorScope() {
    const user = this.root.userStore.user;
    return user ? `${user.companyId}:${user.id}` : null;
  }

  setNavigation = (navigation: RecordNavigation | null) => {
    if (navigation && navigation.companyId !== this.root.userStore.user?.companyId) return;
    if (navigation && this.navigation && navigation.schemaRevision < this.navigation.schemaRevision) return;
    const recovered = !navigation || !this.navigation || navigation.schemaRevision > this.navigation.schemaRevision;
    this.navigation = navigation;
    if (recovered) this.navigationRefreshFailed = false;
  };

  refreshNavigation = async () => {
    const scope = this.actorScope;
    const request = ++this.navigationRequest;
    try {
      const navigation = await actionData(getRecordNavigationAction());
      if (scope !== this.actorScope || request !== this.navigationRequest) return;
      runInAction(() => {
        this.setNavigation(navigation);
        if (this.navigation === navigation) this.navigationRefreshFailed = false;
      });
    } catch (error) {
      if (scope === this.actorScope && request === this.navigationRequest) {
        runInAction(() => {
          this.navigationRefreshFailed = true;
        });
      }
      throw error;
    }
  };

  openLinkedRecords = (selection: LinkedRecordsSelection) => {
    this.linkedRecords = selection;
  };

  closeLinkedRecords = () => {
    this.linkedRecords = null;
  };

  setOpening = (opening: boolean) => {
    this.isOpening = opening;
  };

  setEditor = (editor: RecordEditorStore | null) => {
    if (this.editor) {
      this.editor.close();
      this.root.unregisterModalStore(this.editor);
    }
    this.editor = editor;
    if (editor) this.root.registerModalStore(editor);
  };

  subscribe = (refresh: RecordListener["refresh"], replaced?: RecordListener["replaced"]) => {
    const listener = { refresh, replaced };
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  registerRoute = (pathname: string) => {
    this.readyRoutes.set(pathname, (this.readyRoutes.get(pathname) ?? 0) + 1);
    return action(() => {
      const count = this.readyRoutes.get(pathname) ?? 0;
      if (count <= 1) this.readyRoutes.delete(pathname);
      else this.readyRoutes.set(pathname, count - 1);
    });
  };

  routeReady = (pathname: string) =>
    (!pathname.startsWith("/records/") && pathname !== "/configure") || this.readyRoutes.has(pathname);

  registerPageEditor = (editor: RecordEditorStore) => {
    const registration = { editor, actorScope: this.actorScope };
    this.pageEditor = registration;
    return () => {
      if (this.pageEditor === registration) this.pageEditor = null;
    };
  };

  handOffDraft = (editor: RecordEditorStore, discardPageDraft = false): boolean => {
    const handoff =
      editor.record && editor.hasUnsavedChanges
        ? {
            key: recordKey(editor.record.ref),
            actorScope: this.actorScope,
            draft: {
              presentation: editor.presentation,
              record: editor.record,
              savedState: toJS(editor.savedState),
              form: toJS(editor.form),
            },
          }
        : null;
    const page = this.pageEditor?.actorScope === this.actorScope ? this.pageEditor.editor : null;
    if (
      page &&
      page !== editor &&
      page.record &&
      editor.record &&
      recordKey(page.record.ref) === recordKey(editor.record.ref)
    ) {
      const compose = this.root.threadComposeStore;
      const ownsCompose = compose?.sourceContextKey === page.channelComposeKey;
      if (page.isLoading || page.pendingOperationId || (ownsCompose && compose.isLoading)) return false;
      if ((page.hasUnsavedChanges || page.hasRelatedDraft) && !discardPageDraft) return false;
      const pageIsLatest =
        page.presentation.model.revision >= editor.presentation.model.revision &&
        page.record.version >= editor.record.version;
      const drawerIsLatest =
        editor.presentation.model.revision >= page.presentation.model.revision &&
        editor.record.version >= page.record.version;
      if (!pageIsLatest && !drawerIsLatest) {
        editor.markStale();
        return false;
      }
      const latest = drawerIsLatest ? editor : page;
      if (ownsCompose) compose.discardNewThread();
      if (handoff) page.restoreDraft(handoff.draft, latest.presentation, latest.record as RecordDto);
      else {
        page.resetForm();
        page.receiveLatest({ ...latest.presentation, record: latest.record });
      }
      this.clearDraftHandoff();
      return true;
    }
    this.clearDraftHandoff();
    this.draftHandoff = handoff;
    if (handoff) {
      const sourceForm = editor.form;
      this.draftHandoffGuard = {
        get withUnsavedChangesGuard() {
          return editor.withUnsavedChangesGuard;
        },
        hasUnsavedChanges: true,
        get isLoading() {
          return editor.isLoading;
        },
        captureNavigationDiscard: () => () => {
          if (this.draftHandoff !== handoff) return;
          this.clearDraftHandoff();
          if (editor.form !== sourceForm) return;
          editor.resetForm();
          editor.close();
        },
      };
      this.root.navigationGuard.register(this.draftHandoffGuard);
    }
    return true;
  };

  peekDraftHandoff = (ref: RecordRef | undefined) => {
    const queued = this.draftHandoff;
    const draft =
      queued && ref && queued.actorScope === this.actorScope && queued.key === recordKey(ref) ? queued.draft : null;
    return { queued, draft };
  };

  clearDraftHandoff = () => {
    this.draftHandoff = null;
    const guard = this.draftHandoffGuard;
    this.draftHandoffGuard = null;
    if (guard) this.root.navigationGuard.unregister(guard);
  };

  acknowledgeDraftHandoff = (queued: QueuedRecordDraftHandoff | null) => {
    if (queued && this.draftHandoff === queued && queued.actorScope === this.actorScope) {
      const releaseSource = this.draftHandoffGuard?.captureNavigationDiscard?.();
      if (releaseSource) releaseSource();
      else this.clearDraftHandoff();
    }
  };

  invalidate = async (version?: ReplacedRecordVersion) => {
    this.hasInvalidated = true;
    if (version) for (const listener of this.listeners) listener.replaced?.(version);
    await Promise.all([...this.detailLayouts.values()].map((layout) => layout.refresh()));
    const results = await Promise.allSettled([...this.listeners].map((listener) => listener.refresh()));
    for (const result of results) if (result.status === "rejected") reportApplicationError(result.reason);
  };

  private readonly layoutNotifications: RecordDetailLayoutNotifications = {
    saveFailed: (layout) => {
      const t = this.root.localeStore.getTranslation;
      toast.error(t("RecordModel.detailLayoutSaveFailed"), {
        id: `record-detail-layout:${layout.state.typeId}`,
        duration: Infinity,
        action: {
          label: t("ErrorCard.retry"),
          onClick: () => runUserAction(layout.retry),
        },
        cancel: { label: t("Common.actions.discard"), onClick: layout.discard },
      });
    },
    saveRecovered: (layout) => {
      toast.dismiss(`record-detail-layout:${layout.state.typeId}`);
    },
  };

  getDetailLayout = (initial: RecordDetailLayoutResult) => {
    let layout = this.detailLayouts.get(initial.typeId);
    if (!layout) {
      layout = new RecordDetailLayoutStore(initial, this.layoutNotifications);
      this.detailLayouts.set(initial.typeId, layout);
      this.root.navigationGuard.register(layout);
    }
    return layout;
  };

  close = () => {
    this.opening += 1;
    this.accessDenied = false;
    this.setOpening(false);
    this.editor?.close();
  };

  open = (
    input: { typeId: string; recordId?: string; values?: Record<string, RecordScalar> },
    target?: HTMLElement | null,
    fallback?: HTMLElement | null,
  ) => {
    this.root.navigationGuard.tryNavigate(() =>
      runUserAction(async () => {
        const scope = this.actorScope;
        const opening = ++this.opening;
        runInAction(() => {
          this.accessDenied = false;
        });
        this.setOpening(true);
        try {
          const result = await getRecordEditorAction({
            typeId: input.typeId,
            ...(input.recordId ? { recordId: input.recordId } : {}),
          });
          if (opening !== this.opening || scope !== this.actorScope) return;
          if (!result.ok) {
            if (input.recordId && result.code === CustomErrorCode.permissionDenied) {
              runInAction(() => {
                this.accessDenied = true;
              });
            } else toastZodErrorTree(result.error);
            return;
          }
          const editor = new RecordEditorStore(this.root, result.data, this.invalidate);
          handOffSheet();
          this.setEditor(editor);
          editor.edit(result.data, result.data.record, null, input.values);
          if (target) editor.openFrom(target, fallback);
        } finally {
          if (opening === this.opening) this.setOpening(false);
        }
      }),
    );
  };
}
