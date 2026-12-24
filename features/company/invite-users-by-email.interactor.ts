import type { Validated, Data } from "@/core/validation/validation.utils";
import type { EmailService } from "@/features/email/email.service";
import type { GetOrCreateInviteTokenInteractor } from "@/features/company/get-or-create-invite-token.interactor";
import type { GetCompanyRepo } from "@/features/company/get-company.repo";
import type { OnboardingFunnelRepo } from "@/features/onboarding-funnel/onboarding-funnel.repo";
import { UNLIMITED_PLAN_LIMITS, type PlanLimitsService } from "@/ee/subscription/plan-limits.service";

import { z } from "zod";

import { createElement } from "react";
import { getTranslations } from "next-intl/server";
import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import CompanyInvite from "@/components/emails/company-invite";
import { getEmailLayoutCopy } from "@/components/emails/base/email-layout-copy";
import { getRequestAppLocale } from "@/i18n/request-app-locale";
import { invitationLink } from "@/features/company/invitation-link";
import { failConflict } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { sha256Hex } from "@/core/utils/hmac";
import { memberName } from "@/core/utils/member-name";

export const InviteUsersByEmailSchema = z.object({
  emails: z.array(z.email()).min(1).max(20),
});

export const InviteUsersByEmailResultSchema = z.object({
  sent: z.number(),
  failed: z.number(),
  failedEmails: z.array(z.email()),
});

export type InviteUsersByEmailData = Data<typeof InviteUsersByEmailSchema>;
type InviteUsersByEmailResult = Data<typeof InviteUsersByEmailResultSchema>;

@TenantInteractor({ resource: Resource.users, manage: "create" })
export class InviteUsersByEmailInteractor extends AuthenticatedInteractor<
  InviteUsersByEmailData,
  InviteUsersByEmailResult
> {
  constructor(
    private readonly emailService: EmailService,
    private readonly getOrCreateInviteToken: GetOrCreateInviteTokenInteractor,
    private readonly companyRepo: GetCompanyRepo,
    private readonly seats: Pick<PlanLimitsService, "admitMembers"> = UNLIMITED_PLAN_LIMITS,
    private readonly funnel?: Pick<OnboardingFunnelRepo, "recordFunnelEvent">,
  ) {
    super();
  }

  @Validate(InviteUsersByEmailSchema)
  @ValidateOutput(InviteUsersByEmailResultSchema)
  async invoke(data: InviteUsersByEmailData): Validated<InviteUsersByEmailResult> {
    const uniqueEmails = Array.from(new Set(data.emails.map((e) => e.toLowerCase())));
    const refused = await this.seats.admitMembers(uniqueEmails.length);
    if (refused) return failConflict(CustomErrorCode.planMemberLimitReached, ["emails"], refused);

    const user = this.user;
    const tokenResult = await this.getOrCreateInviteToken.invoke();
    if (!tokenResult.ok) return tokenResult;

    const inviteLink = await invitationLink(tokenResult.data.token);
    const inviterName = memberName(user);
    const { name: workspace } = await this.companyRepo.findCompanyOrThrow();

    const t = await getTranslations();
    const locale = await getRequestAppLocale();
    const subject = workspace ? t("CompanyInvite.subjectNamed", { workspace }) : t("CompanyInvite.subject");
    const preview = workspace
      ? t("CompanyInvite.previewNamed", { inviterName, workspace })
      : t("CompanyInvite.preview", { inviterName });
    const intro = workspace
      ? t("CompanyInvite.introNamed", { inviterName, workspace })
      : t("CompanyInvite.intro", { inviterName });
    const cta = t("CompanyInvite.cta");
    const fallback = t("CompanyInvite.fallback");
    const layoutCopy = await getEmailLayoutCopy(locale);

    const accepted = await Promise.all(
      uniqueEmails.map((email) =>
        this.emailService.send({
          to: email,
          subject,
          react: createElement(CompanyInvite, {
            locale,
            layoutCopy,
            inviteLink,
            subject,
            preview,
            intro,
            cta,
            fallback,
          }),
          deduplicationKey: `company-invite/${sha256Hex(JSON.stringify([inviteLink, email, locale, inviterName, subject]))}`,
        }),
      ),
    );

    const failedEmails = uniqueEmails.filter((_, index) => !accepted[index]);
    if (failedEmails.length < uniqueEmails.length)
      await this.funnel?.recordFunnelEvent({ type: "inviteSent", occurredAt: new Date() });

    return {
      ok: true as const,
      data: { sent: uniqueEmails.length - failedEmails.length, failed: failedEmails.length, failedEmails },
    };
  }
}
