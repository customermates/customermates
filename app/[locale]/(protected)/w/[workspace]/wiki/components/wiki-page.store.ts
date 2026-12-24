import type { MovedToTrash } from "@/features/trash/moved-to-trash";
import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { WikiPageDto, WikiPageKind } from "@/features/wiki/wiki.schema";

import { action, computed, makeObservable, observable } from "mobx";
import { Action, Resource } from "@/generated/prisma";

import { BaseFormStore } from "@/core/base/base-form.store";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { serializedFailureErrorTree } from "@/core/validation/validation.utils";
import { parseMarkdownToJSON, sameApartFromBlanks, serializeJSONToMarkdown } from "@/components/editor/editor.utils";

import { createWikiPagesAction, deleteWikiPageAction, getWikiPageAction, updateWikiPageAction } from "../actions";

type WikiPageForm = {
  id: string | null;
  title: string;
  markdown: string;
  kind: WikiPageKind;
  whenToUse: string;
  owner: string;
  verifiedAt: Date | null;
  updatedAt: Date | null;
};

function pageForm(page: WikiPageDto | null): WikiPageForm {
  return page
    ? {
        id: page.id,
        title: page.title,
        markdown: page.markdown,
        kind: page.kind,
        whenToUse: page.whenToUse ?? "",
        owner: page.owner ?? "",
        verifiedAt: page.verifiedAt ?? null,
        updatedAt: page.updatedAt,
      }
    : {
        id: null,
        title: "",
        markdown: "",
        kind: "knowledge",
        whenToUse: "",
        owner: "",
        verifiedAt: null,
        updatedAt: null,
      };
}

type PreviousSelection = { requestedPageId?: string; previousPageId: string | null };

export class WikiPageStore extends BaseFormStore<WikiPageForm> {
  editorDocument: object;
  creating = false;
  conflict = false;
  unavailable = false;
  private isSaving = false;
  private receivedPageId: string | null;
  private receivedRequestedPageId?: string;
  private receivedServerSnapshot = false;
  private viewGeneration = 0;
  private pendingMutationSelection: (PreviousSelection & { pageId: string | null }) | null = null;

  constructor(
    rootStore: RootStore,
    page: WikiPageDto | null,
    private onChanged: (pageId: string | null) => void = () => {},
  ) {
    super(rootStore, pageForm(page), Resource.wiki);
    this.editorDocument = parseMarkdownToJSON(page?.markdown ?? "");
    this.receivedPageId = page?.id ?? null;
    makeObservable<this, "isSaving" | "pendingMutationSelection" | "completeMutation" | "completeSave">(this, {
      isSaving: observable,
      pendingMutationSelection: observable.ref,
      completeMutation: action,
      completeSave: action,
      awaitingSelection: computed,
      takesText: computed,
      editorDocument: observable.ref,
      creating: observable,
      conflict: observable,
      unavailable: observable,
      receivePage: action,
      receiveServerPage: action,
      showRestored: action,
      releaseView: action,
      load: action,
      startCreate: action,
      onEditorChange: action,
      resetDocument: action,
      setIsSaving: action,
      setConflict: action,
      setUnavailable: action,
      reload: action,
      onSubmit: action,
      delete: action,
      markVerified: action,
    });
  }

  attachOnChanged = (onChanged: (pageId: string | null) => void): (() => void) => {
    this.onChanged = onChanged;
    return () => {
      if (this.onChanged === onChanged) this.onChanged = () => {};
    };
  };

  initializeServerPage = (page: WikiPageDto | null, requestedPageId?: string) => {
    if (!this.receivedServerSnapshot) this.receiveServerPage(page, requestedPageId);
  };

  get awaitingSelection(): boolean {
    return this.pendingMutationSelection !== null;
  }

  get takesText(): boolean {
    return this.isLoading ? this.isSaving && this.allows(Action.update) : this.canManage;
  }

  setIsSaving = (isSaving: boolean) => {
    this.isSaving = isSaving;
    this.setIsLoading(isSaving);
  };

  private completeMutation = (page: WikiPageDto | null, previousSelection?: PreviousSelection) => {
    this.load(page);
    if (previousSelection) {
      this.pendingMutationSelection = { ...previousSelection, pageId: page?.id ?? null };
      this.setIsLoading(true);
      this.isSaving = page !== null;
    }
    this.onChanged(page?.id ?? null);
  };

  private completeSave = (page: WikiPageDto, sentMarkdown: string, previousSelection?: PreviousSelection) => {
    const written = this.editorDocument;
    const hasNewerText = this.form.markdown !== sentMarkdown;
    this.completeMutation(page, previousSelection);
    if (hasNewerText) this.onEditorChange(written);
    else if (sameApartFromBlanks(written, this.editorDocument)) this.editorDocument = written;
  };

  showRestored = (pageId: string) => {
    if (this.pendingMutationSelection) this.pendingMutationSelection = { ...this.pendingMutationSelection, pageId };
    this.onChanged(pageId);
  };

  receiveServerPage = (page: WikiPageDto | null, requestedPageId?: string) => {
    const pending = this.pendingMutationSelection;
    if (pending) {
      const acknowledged = pending.pageId
        ? requestedPageId === pending.pageId
        : requestedPageId === undefined && page?.id !== pending.previousPageId;
      const anotherSelection =
        requestedPageId !== pending.requestedPageId && requestedPageId !== (pending.pageId ?? undefined);
      if (!acknowledged && !anotherSelection) return;
      this.pendingMutationSelection = null;
      this.setIsSaving(false);
    }
    const selectionChanged = this.receivedServerSnapshot && this.receivedRequestedPageId !== requestedPageId;
    this.receivedServerSnapshot = true;
    this.receivedRequestedPageId = requestedPageId;
    if (selectionChanged && requestedPageId !== this.form.id) this.load(page);
    else this.receivePage(page);
  };

  releaseView = () => {
    this.receivedServerSnapshot = false;
    this.receivedRequestedPageId = undefined;
    this.load(null);
  };

  receivePage = (page: WikiPageDto | null) => {
    const samePage = this.receivedPageId === (page?.id ?? null);
    if (this.creating || this.hasUnsavedChanges || this.isLoading) return;
    if (samePage && page && this.form.updatedAt && page.updatedAt.getTime() < this.form.updatedAt.getTime()) return;
    if (
      samePage &&
      page &&
      this.form.updatedAt?.getTime() === page.updatedAt.getTime() &&
      (page.verifiedAt?.getTime() ?? 0) < (this.form.verifiedAt?.getTime() ?? 0)
    )
      return;
    if (
      samePage &&
      page &&
      this.form.updatedAt?.getTime() === page.updatedAt.getTime() &&
      this.form.title === page.title &&
      this.form.markdown === page.markdown &&
      this.form.kind === page.kind &&
      this.form.whenToUse === (page.whenToUse ?? "") &&
      this.form.owner === (page.owner ?? "") &&
      (this.form.verifiedAt?.getTime() ?? null) === (page.verifiedAt?.getTime() ?? null)
    )
      return;
    this.load(page);
  };

  load = (page: WikiPageDto | null) => {
    this.viewGeneration += 1;
    this.pendingMutationSelection = null;
    this.receivedPageId = page?.id ?? null;
    this.creating = false;
    this.conflict = false;
    this.unavailable = false;
    this.isSaving = false;
    this.onInitOrRefresh(pageForm(page));
    this.editorDocument = parseMarkdownToJSON(this.form.markdown);
  };

  startCreate = (initialTitle = "") => {
    if (!this.allows(Action.create) || this.isLoading) return;
    this.viewGeneration += 1;
    this.pendingMutationSelection = null;
    this.creating = true;
    this.conflict = false;
    this.unavailable = false;
    this.onInitOrRefresh(pageForm(null));
    if (initialTitle) this.onChange("title", initialTitle);
    this.editorDocument = parseMarkdownToJSON("");
  };

  onEditorChange = (document: object) => {
    if (!this.takesText) return;
    this.editorDocument = document;
    this.onChange("markdown", serializeJSONToMarkdown(document));
  };

  resetDocument = () => {
    this.resetForm();
    this.editorDocument = parseMarkdownToJSON(this.form.markdown);
  };

  setConflict = (conflict: boolean) => {
    this.conflict = conflict;
  };

  setUnavailable = () => {
    this.unavailable = true;
  };

  reload = async (): Promise<void> => {
    if (!this.form.id || this.isLoading) return;
    const generation = this.viewGeneration;
    this.setIsLoading(true);
    try {
      const result = await getWikiPageAction(this.form.id);
      if (generation !== this.viewGeneration) return;
      if (!result.ok && result.code === CustomErrorCode.wikiPageNotFound) this.setUnavailable();
      else if (!result.ok) this.setError(result.error);
      else {
        this.load(result.data);
        this.onChanged(result.data.id);
      }
    } finally {
      if (generation === this.viewGeneration) this.setIsLoading(false);
    }
  };

  override onSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (!this.canManage || this.isLoading || (this.form.id && !this.hasUnsavedChanges) || this.unavailable) return;

    const generation = this.viewGeneration;
    const previousSelection = { requestedPageId: this.receivedRequestedPageId, previousPageId: this.form.id };
    const creating = this.form.id === null;
    const sentMarkdown = this.form.markdown;
    this.setIsSaving(true);
    const whenToUse = this.form.kind === "procedure" && this.form.whenToUse.trim() ? this.form.whenToUse : undefined;
    try {
      const result = this.form.id
        ? await updateWikiPageAction({
            id: this.form.id,
            expectedUpdatedAt: this.form.updatedAt as Date,
            title: this.form.title,
            markdown: this.form.markdown,
            kind: this.form.kind,
            whenToUse,
            ...(this.form.owner.trim() === this.savedState.owner.trim()
              ? {}
              : { owner: this.form.owner.trim() || null }),
          })
        : await createWikiPagesAction({
            pages: [
              {
                title: this.form.title,
                markdown: this.form.markdown,
                kind: this.form.kind,
                whenToUse,
                owner: this.form.owner.trim() || undefined,
              },
            ],
            requireEmpty: false,
          });

      if (generation !== this.viewGeneration) return;
      if (!result.ok) {
        const conflict =
          result.failure.kind === "conflict" &&
          result.failure.issues.some(
            (issue) =>
              issue.customCode === CustomErrorCode.wikiPageConflict || issue.path.includes("expectedUpdatedAt"),
          );
        const issues = result.failure.issues.map((issue) =>
          issue.path[0] === "pages" && typeof issue.path[1] === "number"
            ? { ...issue, path: issue.path.slice(2) }
            : issue,
        );
        this.setConflict(conflict);
        this.setError(conflict ? undefined : serializedFailureErrorTree({ ...result.failure, issues }));
        return;
      }

      const page = Array.isArray(result.data) ? result.data[0] : result.data;
      this.completeSave(page, sentMarkdown, creating ? previousSelection : undefined);
    } finally {
      if (generation === this.viewGeneration) this.setIsSaving(false);
    }
  };

  markVerified = async (): Promise<void> => {
    if (!this.canManage || !this.form.id || !this.form.updatedAt || this.isLoading || this.hasUnsavedChanges) return;
    const generation = this.viewGeneration;
    this.setIsLoading(true);
    try {
      const result = await updateWikiPageAction({
        id: this.form.id,
        expectedUpdatedAt: this.form.updatedAt,
        verified: true,
      });
      if (generation !== this.viewGeneration) return;
      if (!result.ok) {
        const conflict = result.failure.kind === "conflict";
        this.setConflict(conflict);
        this.setError(conflict ? undefined : serializedFailureErrorTree(result.failure));
        return;
      }
      this.load(result.data);
    } finally {
      if (generation === this.viewGeneration) this.setIsLoading(false);
    }
  };

  delete = async (): Promise<boolean | MovedToTrash> => {
    if (!this.allows(Action.delete) || !this.form.id || !this.form.updatedAt || this.isLoading) return false;

    const generation = this.viewGeneration;
    const previousSelection = { requestedPageId: this.receivedRequestedPageId, previousPageId: this.form.id };
    this.setIsLoading(true);
    try {
      const result = await deleteWikiPageAction({
        id: this.form.id,
        expectedUpdatedAt: this.form.updatedAt,
      });
      if (!result.ok) {
        if (generation === this.viewGeneration) this.setError(serializedFailureErrorTree(result.failure));
        return false;
      }
      if (generation === this.viewGeneration) this.completeMutation(null, previousSelection);
      return { trashBatchId: result.data.trashBatchId };
    } finally {
      if (generation === this.viewGeneration) this.setIsLoading(false);
    }
  };
}
