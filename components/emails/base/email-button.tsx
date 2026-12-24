import { Button } from "@react-email/components";

import { EMAIL_PRIMARY, EMAIL_PRIMARY_FOREGROUND } from "./email-tokens";

type Props = {
  href: string;
  children: string;
  color?: { background: string; text: string };
};

export function EmailButton({ href, children, color }: Props) {
  return (
    <Button
      href={href}
      style={{
        display: "inline-block",
        padding: "11px 18px",
        borderRadius: "6px",
        backgroundColor: color?.background ?? EMAIL_PRIMARY,
        color: color?.text ?? EMAIL_PRIMARY_FOREGROUND,
        fontSize: "14px",
        lineHeight: "18px",
        fontWeight: 600,
        textDecoration: "none",
      }}
    >
      {children}
    </Button>
  );
}
