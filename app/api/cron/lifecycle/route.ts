import * as ErrorReporter from "@/core/observability/server";

import {
  getBeginScheduledJobsInteractor,
  getDeactivateUsersAfterSubscriptionGracePeriodInteractor,
  getSendTrialExtensionOfferInteractor,
  getSendWelcomeAndDemoInteractor,
  getDeleteConnectedAccountsForExpiredTrialsInteractor,
  getDeleteConnectedAccountsForInactiveOwnersInteractor,
  getDeleteOrphanedUnipileAccountsInteractor,
  getExpireAdAttributionInteractor,
  getSendLegalDocumentNoticesInteractor,
  getPruneRoutineRunsInteractor,
  getPruneAutomationRuleRunsInteractor,
  getPruneAgentJobsInteractor,
  getPruneNotificationsInteractor,
  getPruneIncomingWebhookDeliveriesInteractor,
  getPrunePublicFormSubmissionsInteractor,
  getPruneBookingsInteractor,
  getSendNotificationDigestInteractor,
  getPruneDraftSendsInteractor,
  getPruneInboundEventsInteractor,
  getPurgeExpiredTrashInteractor,
  getPurgeExpiredRecordFilesInteractor,
  getNormalizePhoneIdentitiesInteractor,
  getPruneWikiKnowledgeGapsInteractor,
  getSyncStaleWikiSectionsInteractor,
  getUploadAdConversionsSystemInteractor,
} from "@/core/di";
import { isUnipileRateLimit, isUnipileTransientError } from "@/ee/messaging/messaging.service";
import { cronRequestRefusal } from "@/core/api/cron-authorization";
import { env } from "@/env";

export const runtime = "nodejs";
export const maxDuration = 300;

type LifecycleStep = [name: string, run: () => Promise<unknown>];

function concurrentSteps(keepRemovedFiles: Promise<boolean>): LifecycleStep[] {
  const retention: LifecycleStep[] = [
    ["expireAdAttribution", () => getExpireAdAttributionInteractor().invoke()],
    ["pruneRoutineRuns", () => getPruneRoutineRunsInteractor().invoke()],
    ["pruneAutomationRuleRuns", () => getPruneAutomationRuleRunsInteractor().invoke()],
    ["pruneAgentJobs", () => getPruneAgentJobsInteractor().invoke()],
    ["pruneNotifications", () => getPruneNotificationsInteractor().invoke()],
    ["pruneIncomingWebhookDeliveries", () => getPruneIncomingWebhookDeliveriesInteractor().invoke()],
    ["prunePublicFormSubmissions", () => getPrunePublicFormSubmissionsInteractor().invoke()],
    ["pruneBookings", () => getPruneBookingsInteractor().invoke()],
    ["sendNotificationDigest", () => getSendNotificationDigestInteractor().invoke()],
    ["pruneDraftSends", () => getPruneDraftSendsInteractor().invoke()],
    ["pruneInboundEvents", () => getPruneInboundEventsInteractor().invoke()],
    ["purgeExpiredTrash", () => keepRemovedFiles.then(() => getPurgeExpiredTrashInteractor().invoke())],
    [
      "purgeExpiredRecordFiles",
      () => keepRemovedFiles.then((keep) => (keep ? undefined : getPurgeExpiredRecordFilesInteractor().invoke())),
    ],
    ["normalizePhoneIdentities", () => getNormalizePhoneIdentitiesInteractor().invoke()],
    ["pruneWikiKnowledgeGaps", () => getPruneWikiKnowledgeGapsInteractor().invoke()],
    [
      "syncStaleWikiSections",
      () =>
        getSyncStaleWikiSectionsInteractor()
          .invoke()
          .catch((error: unknown) => {
            ErrorReporter.captureException(error, { tags: { kind: "wiki-section-cron-sync" } });
          }),
    ],
  ];
  if (env.APP_MODE !== "cloud") return retention;

  const unipile: LifecycleStep[] = env.UNIPILE_API_KEY
    ? [
        [
          "deleteConnectedAccountsForExpiredTrials",
          () => getDeleteConnectedAccountsForExpiredTrialsInteractor().invoke(),
        ],
        [
          "deleteConnectedAccountsForInactiveOwners",
          () => getDeleteConnectedAccountsForInactiveOwnersInteractor().invoke(),
        ],
      ]
    : [];

  return [
    ["sendWelcomeAndDemo", () => getSendWelcomeAndDemoInteractor().invoke()],
    ["sendTrialExtensionOffer", () => getSendTrialExtensionOfferInteractor().invoke()],
    [
      "deactivateUsersAfterSubscriptionGracePeriod",
      () => getDeactivateUsersAfterSubscriptionGracePeriodInteractor().invoke(),
    ],
    ...unipile,
    ["sendLegalDocumentNotices", () => getSendLegalDocumentNoticesInteractor().invoke()],
    ...retention,
  ];
}

type StepFailure = { name: string; error: unknown };

async function failedSteps(steps: LifecycleStep[]): Promise<StepFailure[]> {
  const results = await Promise.allSettled(steps.map(([, run]) => Promise.resolve().then(run)));

  return steps.flatMap(([name], index) => {
    const result = results[index];
    return result.status === "rejected" ? [{ name, error: result.reason }] : [];
  });
}

function isRetryableUpstreamFailure(error: unknown): boolean {
  return isUnipileTransientError(error) || isUnipileRateLimit(error);
}

function stepFailureSummary({ name, error }: StepFailure): string {
  return `${name} (${error instanceof Error ? error.message : String(error)})`;
}

export async function GET(req: Request) {
  const refused = cronRequestRefusal(req);
  if (refused) return refused;

  if (env.APP_MODE === "demo") return Response.json({ skipped: "demo-mode" });
  if (env.VERCEL_ENV === "preview") return Response.json({ skipped: "preview-environment" });

  const keepRemovedFiles =
    env.APP_MODE === "cloud"
      ? Promise.resolve(false)
      : getBeginScheduledJobsInteractor()
          .invoke()
          .then((start) => start.keepRemovedFiles);
  await Promise.allSettled([keepRemovedFiles]);
  const failures = await failedSteps(concurrentSteps(keepRemovedFiles));
  if (env.APP_MODE === "cloud") {
    const sequential: LifecycleStep[] = [
      ["uploadAdConversions", () => getUploadAdConversionsSystemInteractor().invoke()],
    ];
    if (env.UNIPILE_API_KEY)
      sequential.push(["deleteOrphanedUnipileAccounts", () => getDeleteOrphanedUnipileAccountsInteractor().invoke()]);
    failures.push(...(await failedSteps(sequential)));
  }

  const retryable = failures.filter(({ error }) => isRetryableUpstreamFailure(error));
  for (const { name, error } of retryable) {
    ErrorReporter.captureException(error, {
      level: "warning",
      tags: { kind: "lifecycle-step", step: name },
    });
  }

  const fatal = failures.filter((failure) => !retryable.includes(failure));

  if (fatal.length) {
    throw new AggregateError(
      fatal.map(({ error }) => error),
      `Lifecycle steps failed: ${fatal.map(stepFailureSummary).join(", ")}`,
    );
  }

  return Response.json({ ok: true });
}
