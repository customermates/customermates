import type { XlsxWizardPorts } from "./xlsx-import-wizard.store";

import { getUsersAction } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions";
import { isClientTransportError } from "@/core/errors/client-transport-error";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { getRecordChoicesAction, getRecordEditorAction, importRecordsAction, queryRecordsAction } from "../../actions";
import { actionData } from "@/core/utils/action-data";
import { xlsxNameOnlyField } from "@/features/data-transfer/import/xlsx/xlsx-linked-records";
import { memberName } from "@/core/utils/member-name";

const FATAL_CODES = new Set([
  "recordSchemaChanged",
  "recordWritePaused",
  "recordTypeNotFound",
  "recordIdempotencyConflict",
]);

const REPEAT_PAUSES_MS = [1_000, 4_000, 10_000];
const BUSY_PAUSES_MS = Array.from({ length: 8 }, () => 10_000);

type ErrorNode = { errors?: unknown; properties?: Record<string, unknown>; items?: unknown[] };

export function firstErrorMessage(tree: unknown): string | null {
  if (!tree || typeof tree !== "object") return null;
  const node = tree as ErrorNode;
  if (Array.isArray(node.errors)) {
    const message = node.errors.find((entry): entry is string => typeof entry === "string" && entry.length > 0);
    if (message) return message;
  }
  for (const child of [...Object.values(node.properties ?? {}), ...(node.items ?? [])]) {
    const message = firstErrorMessage(child);
    if (message) return message;
  }
  return null;
}

export function xlsxImportPorts(fallbackMessage: string, interruptedMessage: string): XlsxWizardPorts {
  return {
    queryRecords: async (query) => {
      const result = await queryRecordsAction(query);
      if (result.ok) return { ok: true, data: result.data };
      notifyIfWorkspaceChanged(result);
      return { ok: false };
    },
    listMembers: async (page, pageSize) => {
      const result = await actionData(getUsersAction({ pagination: { page, pageSize } }));
      return {
        members: result.items.map((user) => ({
          id: user.id,
          email: user.email,
          name: memberName(user),
        })),
        totalPages: result.pagination?.totalPages ?? 1,
      };
    },
    listChoices: async (typeId, page, pageSize) => {
      const result = await getRecordChoicesAction({ typeId, page, pageSize });
      if (result.ok) return { ok: true, data: { records: result.data.records, total: result.data.total } };
      notifyIfWorkspaceChanged(result);
      return { ok: false };
    },
    readList: async (typeId) => {
      const result = await getRecordEditorAction({ typeId });
      if (!result.ok) {
        notifyIfWorkspaceChanged(result);
        return null;
      }
      const { model, permittedActions } = result.data;
      const type = model.types.find((candidate) => candidate.id === typeId);
      return {
        label: type?.pluralLabel ?? "",
        nameFieldId: permittedActions.includes("create") ? xlsxNameOnlyField(model, typeId) : null,
      };
    },
    importRecords: async (input) => {
      const repeatPauses = [...REPEAT_PAUSES_MS];
      const busyPauses = [...BUSY_PAUSES_MS];
      let interrupted = false;
      let pause: number | undefined;
      do {
        if (pause !== undefined) await new Promise((resolve) => setTimeout(resolve, pause));
        try {
          const result = await importRecordsAction(input);
          if (result.ok) return { ok: true, data: result.data };
          if (!interrupted || !(result.retryable || result.code === "recordTransactionEnded")) {
            return {
              ok: false,
              message: firstErrorMessage(result.error) ?? fallbackMessage,
              fatal: notifyIfWorkspaceChanged(result) || FATAL_CODES.has(result.code ?? ""),
            };
          }
          pause = (result.retryable ? busyPauses : repeatPauses).shift();
        } catch (error) {
          interrupted ||= isClientTransportError(error);
          if (notifyIfWorkspaceChanged(error) || !interrupted) break;
          pause = repeatPauses.shift();
        }
      } while (pause !== undefined);
      return { ok: false, message: interrupted ? interruptedMessage : fallbackMessage, fatal: true };
    },
  };
}
