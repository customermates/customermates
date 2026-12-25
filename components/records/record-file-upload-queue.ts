import type { FormUploads } from "@/core/base/base-form.store";
import type { RecordFileRequest, RecordFileTransfer, RecordFileUploadStart } from "./record-file-upload";
import type { PreviewFile } from "./use-record-file-preview";

import { action, computed, makeObservable, observable, runInAction, when } from "mobx";

import { sendRecordFileBytes } from "./record-file-upload";

export type RecordFileUpload = {
  key: string;
  fieldId?: string;
  name: string;
  size: number;
  mimeType: string;
  progress: number;
  phase: "uploading" | "reading" | "failed";
  failure: string | null;
  failureCode?: string;
};

type RecordFileUploadRequest<Result> = {
  fieldId?: string;
  room: number;
  refusal: string;
  failure: string;
  start: (file: File) => Promise<RecordFileUploadStart>;
  complete: (fileId: string, file: File) => Promise<RecordFileRequest<Result>>;
  completed: (result: Result) => void;
};

function runningUploads(uploads: readonly RecordFileUpload[]) {
  return uploads.filter((upload) => upload.phase !== "failed");
}

export class RecordFileUploadQueue implements FormUploads {
  uploads: RecordFileUpload[] = [];
  uploaded: PreviewFile[] = [];
  private readonly transfers = new Map<string, RecordFileTransfer>();
  private generation = 0;

  constructor() {
    makeObservable(this, {
      uploads: observable.ref,
      uploaded: observable.ref,
      pending: computed,
      unsaved: computed,
      failures: computed,
      add: action,
      keep: action,
      remove: action,
      clear: action,
    });
  }

  get pending() {
    return runningUploads(this.uploads).length;
  }

  get unsaved() {
    return this.uploads.length;
  }

  get failures(): Record<string, string[]> {
    const failures: Record<string, string[]> = {};
    for (const { fieldId, failure } of this.uploads) if (fieldId && failure) (failures[fieldId] ??= []).push(failure);
    return failures;
  }

  ofField(fieldId: string) {
    const uploads = this.uploads.filter((upload) => upload.fieldId === fieldId);
    return { uploads, pending: runningUploads(uploads).length };
  }

  async settled(): Promise<boolean> {
    const { generation } = this;
    await when(() => this.pending === 0 || this.pending < this.unsaved);
    return generation === this.generation && !this.unsaved;
  }

  keep(file: PreviewFile) {
    this.uploaded = [...this.uploaded, file];
  }

  add<Result>(files: readonly File[], request: RecordFileUploadRequest<Result>) {
    const generation = this.generation;
    const added = files.map((file, index) => {
      const accepted = index < request.room;
      const upload: RecordFileUpload = {
        key: globalThis.crypto.randomUUID(),
        fieldId: request.fieldId,
        name: file.name,
        size: file.size,
        mimeType: file.type || "application/octet-stream",
        progress: 0,
        phase: accepted ? "uploading" : "failed",
        failure: accepted ? null : request.refusal,
      };
      return { file, upload, accepted };
    });
    this.uploads = [...this.uploads, ...added.map(({ upload }) => upload)];
    for (const { file, upload, accepted } of added) if (accepted) void this.run(upload.key, file, generation, request);
  }

  remove(key: string) {
    const transfer = this.transfers.get(key);
    this.transfers.delete(key);
    this.uploads = this.uploads.filter((upload) => upload.key !== key);
    transfer?.abort();
  }

  clear() {
    this.generation += 1;
    for (const transfer of this.transfers.values()) transfer.abort();
    this.transfers.clear();
    this.uploads = [];
  }

  private change(key: string, change: Partial<RecordFileUpload>) {
    runInAction(() => {
      if (!this.uploads.some((upload) => upload.key === key)) return;
      this.uploads = this.uploads.map((upload) => (upload.key === key ? { ...upload, ...change } : upload));
    });
  }

  private async run<Result>(key: string, file: File, generation: number, request: RecordFileUploadRequest<Result>) {
    const current = () => generation === this.generation && this.uploads.some((upload) => upload.key === key);
    const fail = (message: string | null, failureCode?: string) =>
      this.change(key, { phase: "failed", failure: message || request.failure, failureCode });
    try {
      const started = await request.start(file);
      if (!current()) return;
      if (!started.ok) return fail(started.message, started.code);
      const transfer = sendRecordFileBytes(started.data.upload, file, (loaded, total) =>
        this.change(key, { progress: total ? loaded / total : 0 }),
      );
      this.transfers.set(key, transfer);
      const sent = await transfer.done;
      this.transfers.delete(key);
      if (!current()) return;
      if (!sent.ok) return sent.aborted ? this.remove(key) : fail(sent.message);
      this.change(key, { phase: "reading", progress: 1 });
      const completed = await request.complete(started.data.fileId, file);
      if (!current()) return;
      if (!completed.ok) return fail(completed.message);
      runInAction(() => {
        this.uploads = this.uploads.filter((upload) => upload.key !== key);
        request.completed(completed.data);
      });
    } catch {
      if (current()) fail(null);
    }
  }
}
