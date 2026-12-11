import type { EmailService } from "@/features/email/email.service";
import type { ReleaseOwnerRoutinesInteractor } from "@/ee/routines/release-owner-routines.interactor";
import type { LifecycleRecipient } from "./lifecycle-recipient";

import type { DeactivateUsersAfterSubscriptionGracePeriodRepo } from "./deactivate-users-after-subscription-grace-period.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";

import SubscriptionInactivationNotice from "@/components/emails/subscription-inactivation-notice";
import { getEmailLayoutCopy } from "@/components/emails/base/email-layout-copy";
import { getTranslator } from "@/i18n/get-translator";
import { resolveUserLocale } from "@/i18n/user-locale";
import { env } from "@/env";

export const GRACE_PERIOD_BATCH_SIZE = 10;
const GRACE_PERIOD_BATCH_TIMEOUT_MS = 30_000;

function companyBatches(users: LifecycleRecipient[]): LifecycleRecipient[][] {
  const byCompany = new Map<string, LifecycleRecipient[]>();
  for (const user of users) byCompany.set(user.companyId, [...(byCompany.get(user.companyId) ?? []), user]);
  const batches: LifecycleRecipient[][] = [];
  for (const members of byCompany.values()) {
    for (let start = 0; start < members.length; start += GRACE_PERIOD_BATCH_SIZE)
      batches.push(members.slice(start, start + GRACE_PERIOD_BATCH_SIZE));
  }
  return batches;
}

@SystemInteractor
export class DeactivateUsersAfterSubscriptionGracePeriodInteractor {
  constructor(
    private repo: DeactivateUsersAfterSubscriptionGracePeriodRepo,
    private emailService: EmailService,
    private releaseOwnerRoutines: ReleaseOwnerRoutinesInteractor,
  ) {}

  async invoke(): Promise<void> {
    const users = await this.repo.findUsersPastSubscriptionGracePeriod();
    const failures: unknown[] = [];

    for (const batch of companyBatches(users)) {
      try {
        await runInTransaction(
          async () => {
            for (const user of batch) {
              await this.repo.deactivateUserOrThrow(user.id);
              await this.releaseOwnerRoutines.invoke({ companyId: user.companyId, ownerUserId: user.id });
            }
          },
          { companyId: batch[0].companyId, timeout: GRACE_PERIOD_BATCH_TIMEOUT_MS },
        );
      } catch (error) {
        failures.push(error);
        continue;
      }
      for (const user of batch) {
        try {
          await this.sendNotice(user);
        } catch (error) {
          failures.push(error);
        }
      }
    }

    if (failures.length) throw new AggregateError(failures, "Some members past the grace period were not deactivated");
  }

  private async sendNotice(user: LifecycleRecipient): Promise<void> {
    const locale = resolveUserLocale(user);
    const contactHref = `${env.BASE_URL}/contact`;
    const t = await getTranslator(locale, "SubscriptionInactivationNotice");
    const layoutCopy = await getEmailLayoutCopy(locale);
    const workspace = user.company.name;
    const subject = workspace ? t("subjectNamed", { workspace }) : t("subject");

    await this.emailService.send({
      to: user.email,
      subject,
      react: SubscriptionInactivationNotice({
        locale,
        layoutCopy,
        greeting: t("greeting", { firstName: user.firstName }),
        body: workspace ? t("bodyNamed", { workspace }) : t("body"),
        cta: t("cta"),
        dismiss: t("dismiss"),
        scheduleFallback: t("scheduleFallback"),
        signoff: t("signoff"),
        subject,
        title: t("title"),
        href: contactHref,
      }),
    });
  }
}
