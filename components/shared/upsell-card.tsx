import type { ReactNode } from "react";

import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";

type HeaderProps = {
  title: string;
  eyebrow?: ReactNode;
  preview?: ReactNode;
};

export function UpsellCardHeader({ title, eyebrow, preview }: HeaderProps) {
  return (
    <AppCardHeader className="flex-col items-stretch gap-5" data-upsell-card-header="">
      {preview}

      <span className="flex flex-col gap-1.5">
        {eyebrow ? <span className="text-xs font-medium text-muted-foreground">{eyebrow}</span> : null}

        <h2 className="text-x-xl text-balance">{title}</h2>
      </span>
    </AppCardHeader>
  );
}

type BodyProps = {
  description?: ReactNode;
  highlights?: ReactNode;
};

export function UpsellCardBody({ description, highlights }: BodyProps) {
  return (
    <AppCardBody>
      {description ? <p className="text-x-sm text-subdued">{description}</p> : null}

      {highlights}
    </AppCardBody>
  );
}
