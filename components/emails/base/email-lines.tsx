import type { ReactNode } from "react";

import { Fragment } from "react";

type Props = { children: ReactNode };

export function EmailLines({ children }: Props) {
  if (typeof children !== "string") return children;

  return children.split(/\r?\n/u).map((line, index) => (
    <Fragment key={index}>
      {index > 0 ? <br /> : null}

      {line}
    </Fragment>
  ));
}
