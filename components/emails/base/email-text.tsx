import type { PropsWithChildren } from "react";

import { Text } from "@react-email/components";

import { EMAIL_MUTED_TEXT, EMAIL_TEXT } from "./email-tokens";

type Props = PropsWithChildren<{ muted?: boolean; preLine?: boolean; strong?: boolean }>;

export function EmailText({ muted, preLine, strong, children }: Props) {
  return (
    <Text
      style={{
        ...(muted ? EMAIL_MUTED_TEXT : EMAIL_TEXT),
        whiteSpace: preLine ? "pre-line" : undefined,
        fontWeight: strong ? 600 : undefined,
      }}
    >
      {children}
    </Text>
  );
}
