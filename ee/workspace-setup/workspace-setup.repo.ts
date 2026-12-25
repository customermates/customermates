import type { RecordRef } from "@/features/records/record-model.schema";
import type { GridRect } from "@/features/widget/widget-grid";
import type { SetupAnswers } from "@/features/workspace-setup/setup-answers.schema";
import type { WorkspaceSetupPatch, WorkspaceSetupRecord } from "./workspace-setup.schema";

export type WorkspaceSetupStart = { answers: SetupAnswers; templateSlug: string | null; timeZone: string | null };

export abstract class WorkspaceSetupRepo {
  abstract findCurrent(): Promise<WorkspaceSetupRecord | null>;
  abstract findExampleRecords(): Promise<RecordRef[]>;
  abstract get(id: string): Promise<WorkspaceSetupRecord | null>;
  abstract create(data: WorkspaceSetupStart): Promise<WorkspaceSetupRecord | null>;
  abstract restart(id: string, data: WorkspaceSetupStart): Promise<boolean>;
  abstract mutate(
    id: string,
    change: (setup: WorkspaceSetupRecord) => WorkspaceSetupPatch | null,
  ): Promise<{ setup: WorkspaceSetupRecord; changed: boolean } | null>;
  abstract findWikiPageCreatedSince(title: string, since: Date): Promise<string | null>;
  abstract findOwnedView(surfaceKey: string, name: string): Promise<string | null>;
  abstract ownedWidgetLayouts(): Promise<GridRect[]>;
}
