import type { PropsWithChildren } from "react";

import { Link } from "@react-email/components";

import { EMAIL_INK } from "./email-tokens";

type Props = PropsWithChildren<{ href: string; strong?: boolean }>;

export function EmailLink({ href, strong, children }: Props) {
  return (
    <Link
      href={href}
      style={{
        color: EMAIL_INK,
        textDecoration: "underline",
        wordBreak: "break-all",
        fontWeight: strong ? 600 : undefined,
      }}
    >
      {children}
    </Link>
  );
}
