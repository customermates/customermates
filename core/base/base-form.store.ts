import type { FormEvent } from "react";
import type { $ZodErrorTree } from "zod/v4/core";
import type { RootStore } from "../stores/root.store";

import { makeObservable, observable, computed, action } from "mobx";
import equal from "fast-deep-equal/es6";
import { cloneDeep } from "lodash";

import type { Resource } from "@/generated/prisma";
import type { ManageAction } from "@/core/base/resource-access";

import { toastZodErrorTree } from "../utils/toast-zod-error-tree";

import { BaseStore } from "./base.store";
import { assignAt, errorAt, valueAt } from "./form-state";

export type FormUploads = { readonly unsaved: number; clear: () => void; settled: () => Promise<boolean> };

export abstract class BaseFormStore<T extends object = object> extends BaseStore {
  public savedState: T;
  public form: T;
  public isLoading = false;
  public waitsForUploads = false;
  public error: $ZodErrorTree<T> | undefined = undefined;
  public withUnsavedChangesGuard = true;
  public readonly resource?: Resource;
  readonly uploads?: FormUploads;

  constructor(rootStore: RootStore, initialState: T, resource?: Resource) {
    super(rootStore);
    this.savedState = cloneDeep(initialState);
    this.form = { ...initialState };
    this.resource = resource;

    makeObservable(this, {
      savedState: observable,
      form: observable,
      isLoading: observable,
      waitsForUploads: observable,
      error: observable,
      withUnsavedChangesGuard: observable,
      hasUnsavedChanges: computed,
      canAccess: computed,
      canManage: computed,
      isReadOnly: computed,
      isDisabled: computed,
      onInitOrRefresh: action,
      onChange: action,
      resetForm: action,
      setIsLoading: action,
      setWaitsForUploads: action,
      setError: action,
      setWithUnsavedChangesGuard: action,
    });
  }

  get hasUnsavedChanges(): boolean {
    return Boolean(this.uploads?.unsaved) || !equal(this.form, this.savedState);
  }

  onInitOrRefresh = (form: Partial<T>) => {
    this.isLoading = false;
    this.error = undefined;
    this.form = { ...this.form, ...form };
    this.savedState = cloneDeep(this.form);
  };

  setWithUnsavedChangesGuard = (withUnsavedChangesGuard: boolean) => {
    this.withUnsavedChangesGuard = withUnsavedChangesGuard;
  };

  setIsLoading = (isLoading: boolean) => {
    this.isLoading = isLoading;
  };

  setError = (error: $ZodErrorTree<T> | undefined) => {
    this.error = error;
    if (error) toastZodErrorTree(error);
  };

  resetForm = () => {
    this.uploads?.clear();
    this.form = cloneDeep(this.savedState);
    this.error = undefined;
  };

  setWaitsForUploads = (waitsForUploads: boolean) => {
    this.waitsForUploads = waitsForUploads;
  };

  protected async uploadsFinished(): Promise<boolean> {
    if (!this.uploads?.unsaved) return true;
    this.setWaitsForUploads(true);
    const finished = await this.uploads.settled();
    this.setWaitsForUploads(false);
    return finished;
  }

  get canAccess(): boolean {
    if (!this.resource) return true;

    void this.rootStore.userStore.user;
    return this.rootStore.userStore.canAccess(this.resource);
  }

  protected get manageAction(): ManageAction {
    return (this.form as { id?: unknown }).id ? "update" : "create";
  }

  allows(action: ManageAction): boolean {
    if (!this.resource) return true;

    void this.rootStore.userStore.user;
    return this.rootStore.userStore.can(this.resource, action);
  }

  get canManage(): boolean {
    return this.allows(this.manageAction);
  }

  get isReadOnly(): boolean {
    if (!this.resource) return false;

    if (!this.rootStore.userStore.user) return false;

    return !this.allows(this.manageAction);
  }

  get isDisabled(): boolean {
    if (this.isLoading) return true;

    return this.isReadOnly;
  }

  onSubmit?: (event?: FormEvent<HTMLFormElement>) => Promise<void>;

  flushPendingChanges?: () => void;

  getValue = (id: string): unknown => valueAt(this.form, id) ?? undefined;

  getError = (id: string): string[] | undefined => errorAt(this.error, id);

  onChange = (id: string, value: unknown): void => {
    const change = assignAt(this.form, id, value);
    if (!change) return;

    this.afterChange(id, value, change.previousValue);
    this.clearErrorIfSaved();
  };

  protected afterChange(_id: string, _value: unknown, _previousValue: unknown): void {}

  protected clearErrorIfSaved(): void {
    if (this.error && !this.hasUnsavedChanges) this.error = undefined;
  }
}
