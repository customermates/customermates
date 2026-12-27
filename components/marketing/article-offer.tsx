import { BRAND_NAME } from "@/core/config/brand";

import { FactLine } from "./fact-line";
import { MarketingButton } from "./marketing-button";

type Props = {
  action: string;
  buttonLeftHref: string;
  buttonLeftText: string;
  buttonRightHref: string;
  buttonRightText: string;
  description: string;
  hint: string;
};

export function ArticleOffer({
  action,
  buttonLeftHref,
  buttonLeftText,
  buttonRightHref,
  buttonRightText,
  description,
  hint,
}: Props) {
  return (
    <aside
      aria-label={action}
      className="not-prose my-10 rounded-xl border border-border-strong bg-background p-5 sm:p-6"
      data-article-offer=""
    >
      <p className="mk-eyebrow leading-5">{BRAND_NAME}</p>

      <p className="mt-2 text-lg font-semibold tracking-tight text-balance text-foreground">{action}</p>

      <p className="mt-2 max-w-[72ch] text-sm leading-6 text-foreground/80">{description}</p>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <MarketingButton arrow href={buttonLeftHref}>
          {buttonLeftText}
        </MarketingButton>

        <MarketingButton href={buttonRightHref} variant="secondary">
          {buttonRightText}
        </MarketingButton>
      </div>

      <FactLine className="mk-caption mt-3" text={hint} />
    </aside>
  );
}
