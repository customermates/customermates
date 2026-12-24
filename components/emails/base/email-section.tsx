import type { PropsWithChildren } from "react";

import { Section } from "@react-email/components";

export function EmailSection({ children }: PropsWithChildren) {
  return <Section style={{ margin: "24px 0" }}>{children}</Section>;
}
