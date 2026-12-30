import type { Client } from "pg";

import { randomUUID } from "node:crypto";

import { currentLegalDocumentVersions } from "../../constants/legal-documents";
import { DAY_MS } from "../../core/utils/date";

export async function announceChangedTerms(database: Client, workspace: { companyId: string; userId: string }) {
  await database.query(
    'INSERT INTO "EventLog" ("companyId",id,"subjectKind","subjectId","actorId",kind,payload,"deliveredAt") VALUES ($1,$2,\'user\',$3,$3,\'legal.notice_sent\',$4,NOW())',
    [
      workspace.companyId,
      randomUUID(),
      workspace.userId,
      JSON.stringify({
        versions: currentLegalDocumentVersions(),
        changedDocuments: ["terms", "dpa"],
        recipientEmail: "administrator@example.com",
        effectiveAt: new Date(Date.now() + 14 * DAY_MS).toISOString(),
      }),
    ],
  );
}

export async function withdrawChangedTerms(database: Client, companyId: string) {
  await database.query('DELETE FROM "EventLog" WHERE "companyId"=$1 AND kind=\'legal.notice_sent\'', [companyId]);
}
