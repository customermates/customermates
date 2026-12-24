import type { PropsWithChildren } from "react";

import { Text } from "@react-email/components";

import { EmailLines } from "./email-lines";
import { EMAIL_MUTED_TEXT, EMAIL_TEXT } from "./email-tokens";

type Props = PropsWithChildren<{ muted?: boolean; preLine?: boolean; strong?: boolean }>;

export function EmailText({ muted, preLine, strong, children }: Props) {
  return (
    <Text style={{ ...(muted ? EMAIL_MUTED_TEXT : EMAIL_TEXT), fontWeight: strong ? 600 : undefined }}>
      {preLine ? <EmailLines>{children}</EmailLines> : children}
    </Text>
  );
}
