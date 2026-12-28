import { Fragment } from "react";

import { cn } from "@/core/utils/cn";

const SEPARATOR = " · ";

type Props = {
  className?: string;
  text: string;
};

export function FactLine({ className, text }: Props) {
  const facts = text.split(SEPARATOR);

  return (
    <p className={cn("text-balance", className)}>
      {facts.map((fact, index) => (
        <Fragment key={`${index}-${fact}`}>
          {index > 0 ? " " : null}

          <span className="inline-block">{index < facts.length - 1 ? `${fact}${SEPARATOR.trimEnd()}` : fact}</span>
        </Fragment>
      ))}
    </p>
  );
}
