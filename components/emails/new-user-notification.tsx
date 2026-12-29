import type { NewWorkspaceSignup } from "@/features/acquisition/new-workspace-signup";

import { EmailField } from "@/components/emails/base/email-field";
import { EmailLayout, type EmailLayoutSharedProps } from "@/components/emails/base/email-layout";
import { EmailLink } from "@/components/emails/base/email-link";
import { EmailText } from "@/components/emails/base/email-text";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { workspaceEntryHref } from "@/core/navigation/workspace-paths";
import { env } from "@/env";
import { operatorSignupFields } from "@/features/acquisition/new-workspace-signup";

type Props = EmailLayoutSharedProps & {
  user?: { email: string; name: string };
  provider?: string;
  signup?: NewWorkspaceSignup;
  company?: boolean;
  usersHref?: string;
};

export default function NewUserNotification({ user, provider, signup, company, usersHref, ...layoutProps }: Props) {
  const subject = company ? "New company signup" : "New user registration";
  const signupFields = signup ? operatorSignupFields(signup) : [];

  return (
    <EmailLayout {...layoutProps} preview={subject} title={subject}>
      {user ? <EmailField label="User">{`${user.name} (${user.email})`}</EmailField> : null}

      {provider ? <EmailField label="Provider">{provider}</EmailField> : null}

      {signupFields.map((field) => (
        <EmailField key={field.label} label={field.label}>
          {field.value}
        </EmailField>
      ))}

      {usersHref ? (
        <EmailText>
          <EmailLink href={usersHref}>{usersHref}</EmailLink>
        </EmailText>
      ) : null}
    </EmailLayout>
  );
}

NewUserNotification.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  provider: "Google",
  company: true,
  usersHref: `${env.BASE_URL}${workspaceEntryHref("/operator/users")}`,
  signup: {
    businessEmail: true,
    teamSize: "small",
    campaign: { source: "google", medium: "cpc", campaign: "de-company-k1", content: null, term: null },
    template: null,
    lastPage: "/de/features/simple-crm",
  },
} satisfies Props;
