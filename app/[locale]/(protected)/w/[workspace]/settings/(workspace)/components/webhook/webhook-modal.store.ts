import type { RecordModelView } from "@/features/records/record-model.schema";
import { getRecordModelAction } from "@/app/[locale]/(protected)/w/[workspace]/records/actions";
import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { UpsertWebhookData } from "@/features/webhook/upsert-webhook.interactor";
import type { WebhookDto } from "@/features/webhook/webhook.schema";

import { action, computed, makeObservable, observable, override, runInAction, toJS, when } from "mobx";
import { Resource } from "@/generated/prisma";
import { z } from "zod";

import { deleteWebhookAction, getWebhookEventOptionsAction, upsertWebhookAction } from "../../actions";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { captureApplicationError } from "@/core/errors/report-application-error";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { parseWebhookHeaderLines } from "@/features/webhook/webhook-header-lines";
import { WebhookEventSchema, isWebhookOwnerPauseReason } from "@/features/webhook/webhook.schema";
import { omit } from "lodash";
import { actionData } from "@/core/utils/action-data";

type WebhookFormData = Omit<UpsertWebhookData, "headers" | "events"> & {
  headers?: string;
  events?: WebhookDto["events"];
  pausedReason?: WebhookDto["pausedReason"];
};

export const EMPTY_WEBHOOK_FORM: Required<Pick<WebhookFormData, "url" | "events" | "headers" | "enabled">> &
  WebhookFormData = {
  id: undefined,
  recordTrigger: null,
  recordSources: null,
  recordOwnerUserId: undefined,
  url: "",
  description: undefined,
  events: [],
  secret: undefined,
  headers: "",
  bodyTemplate: undefined,
  enabled: true,
  pausedReason: null,
};

export class WebhookModalStore extends BaseModalStore<WebhookFormData> {
  showSecret = false;
  recordModel: RecordModelView | null = null;
  modelLoading = false;
  modelLoadFailed = false;
  eventOptions: ReadonlyArray<WebhookDto["events"][number]> | null = null;
  eventsLoadFailed = false;
  private modelRequest = 0;
  private awaitsFirstList = false;

  constructor(rootStore: RootStore) {
    super(rootStore, { ...EMPTY_WEBHOOK_FORM, events: [] }, Resource.api);

    makeObservable(this, {
      showSecret: observable,
      recordModel: observable.ref,
      modelLoading: observable,
      modelLoadFailed: observable,
      eventOptions: observable.ref,
      eventsLoadFailed: observable,
      eventItems: computed,
      loadEventOptions: action,
      usesRecordTrigger: computed,
      watchesRecordChanges: computed,
      ownsRecordAccess: computed,
      canManage: override,
      isReadOnly: override,
      isDisabled: override,
      pausedNextStep: computed,
      loadRecordModel: action,
      cancelModelLoad: action,

      add: action,
      delete: action,
      deleteById: action,
      onSubmit: action,
      toggleShowSecret: action,
    });
  }

  get eventItems() {
    const offered = new Set<string>([...(this.eventOptions ?? []), ...(this.form.events ?? [])]);
    return WebhookEventSchema.options.filter((event) => offered.has(event)).map((event) => ({ key: event }));
  }

  loadEventOptions = async () => {
    this.eventsLoadFailed = false;
    try {
      const options = await actionData(getWebhookEventOptionsAction());
      runInAction(() => {
        this.eventOptions = options;
      });
    } catch (error) {
      captureApplicationError(error);
      runInAction(() => {
        this.eventsLoadFailed = true;
      });
    }
  };

  get usesRecordTrigger() {
    return this.form.events?.some((event) => event.startsWith("record.")) ?? false;
  }

  get watchesRecordChanges() {
    return this.form.events?.includes("record.updated") ?? false;
  }

  get ownsRecordAccess() {
    return this.ownsRecordAccessOf(this.savedState);
  }

  ownsRecordAccessOf(webhook: { recordOwnerUserId?: string | null }) {
    const user = this.rootStore.userStore.user;
    return !webhook.recordOwnerUserId || webhook.recordOwnerUserId === user?.id || Boolean(user?.role?.isSystemRole);
  }

  override get canManage() {
    return super.canManage && this.ownsRecordAccess;
  }

  override get isReadOnly() {
    return !this.canManage;
  }

  get pausedNextStep(): "askAdmin" | "chooseTrigger" | "takeOver" | null {
    const reason = this.form.pausedReason;
    if (!reason) return null;
    if (!this.canManage) return "askAdmin";
    return isWebhookOwnerPauseReason(reason) ? "takeOver" : "chooseTrigger";
  }

  private get takesOver() {
    const { enabled, pausedReason, recordOwnerUserId } = this.form;
    return (
      Boolean(enabled) &&
      isWebhookOwnerPauseReason(pausedReason) &&
      recordOwnerUserId === this.savedState.recordOwnerUserId
    );
  }

  override get isDisabled() {
    return super.isDisabled || (this.usesRecordTrigger && (!this.recordModel || this.modelLoading));
  }

  protected override afterChange(id: string, value: unknown, previous: unknown) {
    if (id === "recordTrigger.query.typeId" && value !== previous && this.form.recordTrigger) {
      this.form.recordTrigger = {
        query: { typeId: String(value), filters: [], relationships: [] },
        changedFieldIds: [],
      };
    }
    if (id !== "events") return;
    if (!this.usesRecordTrigger) {
      this.form.recordTrigger = null;
      this.form.recordSources = null;
      this.form.recordOwnerUserId = undefined;
      this.awaitsFirstList = false;
    } else if (
      !this.form.recordSources?.length &&
      (!Array.isArray(previous) || !previous.some((event) => String(event).startsWith("record.")))
    )
      this.followFirstList();
  }

  private followFirstList() {
    this.awaitsFirstList = !this.recordModel;
    const type = this.recordModel?.types.find((type) => !type.archived);
    if (type)
      this.form.recordTrigger = { query: { typeId: type.id, filters: [], relationships: [] }, changedFieldIds: [] };
  }

  add = () => {
    this.openWith({ ...EMPTY_WEBHOOK_FORM, events: [] });
  };

  cancelModelLoad = () => {
    this.modelRequest += 1;
    this.modelLoading = false;
    this.awaitsFirstList = false;
  };

  loadRecordModel = async () => {
    const request = ++this.modelRequest;
    this.recordModel = null;
    this.modelLoading = true;
    this.modelLoadFailed = false;
    try {
      const model = await actionData(getRecordModelAction());
      if (request !== this.modelRequest) return;
      runInAction(() => {
        this.recordModel = model;
        if (this.awaitsFirstList) this.followFirstList();
      });
    } catch (error) {
      if (request === this.modelRequest) {
        captureApplicationError(error);
        runInAction(() => {
          this.modelLoadFailed = true;
        });
      }
    } finally {
      if (request === this.modelRequest) {
        runInAction(() => {
          this.modelLoading = false;
        });
      }
    }
  };

  toggleShowSecret = () => {
    this.showSecret = !this.showSecret;
  };

  delete = async (): Promise<boolean> => {
    if (!this.form.id) return false;

    this.setIsLoading(true);

    try {
      const deleted = await this.deleteById(this.form.id);
      if (deleted) this.close();
      return deleted;
    } finally {
      this.setIsLoading(false);
    }
  };

  deleteById = async (id: string): Promise<boolean> => {
    const res = await deleteWebhookAction({ id });
    if (!res.ok) {
      toastZodErrorTree(res.error);
      return false;
    }

    await this.rootStore.webhooksStore.removeItem(res.data);
    return true;
  };

  onSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    this.setIsLoading(true);

    try {
      if (this.usesRecordTrigger) {
        if (this.modelLoadFailed) void this.loadRecordModel();
        await when(() => !this.modelLoading);
        if (!this.recordModel) return;
      }
      const { headers, secret, bodyTemplate, ...form } = toJS(this.form);
      const events = z.object({ events: z.array(WebhookEventSchema) }).safeParse({ events: form.events });
      if (!events.success) {
        this.setError(z.treeifyError(events.error));
        return;
      }
      const parsed = parseWebhookHeaderLines(headers ?? "");
      const res = await upsertWebhookAction({
        ...omit(form, "pausedReason"),
        events: events.data.events,
        recordTrigger:
          this.usesRecordTrigger && form.recordSources?.length
            ? undefined
            : this.usesRecordTrigger
              ? (form.recordTrigger ?? null)
              : null,
        recordSources: this.usesRecordTrigger ? form.recordSources : null,
        recordOwnerUserId: this.usesRecordTrigger && !this.takesOver ? form.recordOwnerUserId : undefined,
        expectedSchemaRevision: this.usesRecordTrigger ? this.recordModel?.revision : undefined,
        secret: secret === "" && !this.savedState.secret ? undefined : secret,
        bodyTemplate: !bodyTemplate?.trim() && !this.savedState.bodyTemplate ? undefined : bodyTemplate,
        headers: Object.keys(parsed).length > 0 ? parsed : null,
      });

      if (res.ok) {
        await this.rootStore.webhooksStore.upsertItem(res.data, { created: !form.id });
        this.close();
      } else this.setError(res.error);
    } finally {
      this.setIsLoading(false);
    }
  };
}
