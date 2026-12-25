import type { EmailService } from "@/features/email/email.service";

import type { SendWelcomeAndDemoRepo, WelcomeRecipient } from "./send-welcome-and-demo.repo";

import { sendClaimedEmail } from "./claimed-email";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";

import TrialWelcome from "@/components/emails/trial-welcome";
import { getEmailLayoutCopy } from "@/components/emails/base/email-layout-copy";
import { WORKSPACE_LANDING_PATH, absoluteWorkspaceUrl } from "@/core/navigation/workspace-paths";
import { env } from "@/env";
import { getTranslator } from "@/i18n/get-translator";
import { resolveUserLocale } from "@/i18n/user-locale";

@SystemInteractor
export class SendWelcomeAndDemoInteractor {
  constructor(
    private repo: SendWelcomeAndDemoRepo,
    private emailService: EmailService,
  ) {}

  async invoke(scope?: { userId: string }): Promise<void> {
    const users = await this.repo.findProspectUsers(scope);
    const membershipsByLogin = new Map<string, WelcomeRecipient[]>();
    for (const user of users.filter((item) => !item.welcomeEmailSentAt)) {
      const login = user.email.toLowerCase();
      membershipsByLogin.set(login, [...(membershipsByLogin.get(login) ?? []), user]);
    }

    for (const [user, ...otherMemberships] of membershipsByLogin.values()) {
      const userIds = [user.id, ...otherMemberships.map((membership) => membership.id)];
      const claimed = await this.repo.claimWelcomeEmailForLoginUnscoped({
        email: user.email,
        userIds,
        sentAt: new Date(),
      });
      if (!claimed) continue;

      await sendClaimedEmail({
        kind: "trial-welcome",
        send: () => this.send(user),
        release: () => this.repo.releaseWelcomeEmailClaimForLoginUnscoped(user.email),
      });
    }
  }

  private async send(user: WelcomeRecipient): Promise<boolean> {
    const locale = resolveUserLocale(user);
    const t = await getTranslator(locale, "TrialWelcome");
    const layoutCopy = await getEmailLayoutCopy(locale);

    return this.emailService.send({
      to: user.email,
      deduplicationKey: `trial-welcome/${user.email.toLowerCase()}`,
      subject: t("subject"),
      react: TrialWelcome({
        locale,
        layoutCopy,
        greeting: t("greeting", { firstName: user.firstName }),
        body: t("body"),
        workspaceReady: t("workspaceReady"),
        cta: t("cta"),
        href: absoluteWorkspaceUrl(env.BASE_URL, locale, user.company.slug, WORKSPACE_LANDING_PATH),
        planNote: t("planNote"),
        dismiss: t("dismiss"),
        signoff: t("signoff"),
        subject: t("subject"),
        title: t("title"),
      }),
    });
  }
}
