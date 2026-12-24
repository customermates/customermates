import type { PropsWithChildren } from "react";

import { Section, Text } from "@react-email/components";

import { EmailLines } from "./email-lines";
import { EMAIL_FIELD, EMAIL_FIELD_LABEL, EMAIL_FIELD_VALUE } from "./email-tokens";

type Props = PropsWithChildren<{ label: string }>;

export function EmailField({ label, children }: Props) {
  return (
    <Section style={EMAIL_FIELD}>
      <Text style={EMAIL_FIELD_LABEL}>{label}</Text>

      <Text style={{ ...EMAIL_FIELD_VALUE, whiteSpace: "pre-wrap" }}>
        <EmailLines>{children}</EmailLines>
      </Text>
    </Section>
  );
}
