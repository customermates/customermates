import { ArrowRight } from "lucide-react";

import { LinkCard } from "@/components/marketing/link-card";

export type TemplateCardData = {
  family: string;
  familyLabel: string;
  href: string;
  name: string;
  slug: string;
  summary: string;
};

type Props = {
  data: TemplateCardData;
  openLabel: string;
  worksWith: string;
};

export function TemplateCard({ data, openLabel, worksWith }: Props) {
  return (
    <li data-template-card={data.slug} data-template-family={data.family}>
      <LinkCard
        wholeText
        foot={
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span>{worksWith}</span>

            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              {openLabel}

              <ArrowRight
                aria-hidden
                className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
              />
            </span>
          </div>
        }
        heading="h3"
        href={data.href}
        meta={data.familyLabel}
        text={data.summary}
        title={data.name}
      />
    </li>
  );
}
