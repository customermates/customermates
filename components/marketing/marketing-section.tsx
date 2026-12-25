import type { ElementType, ReactNode } from "react";

import { cn } from "@/core/utils/cn";

import { MarketingContainer } from "./marketing-container";
import { SectionHeader } from "./section-header";

const SPACE_TOP_CLASS = { none: "pt-0", small: "pt-6 sm:pt-8" };

type Props = {
  children?: ReactNode;
  className?: string;
  containerClassName?: string;
  description?: string;
  eyebrow?: string;
  headerAlign?: "center" | "start";
  headingAs?: ElementType;
  headingClassName?: string;
  id?: string;
  spaceTop?: "none" | "small";
  title?: string;
};

export function MarketingSection({
  children,
  className,
  containerClassName,
  description,
  eyebrow,
  headerAlign = "center",
  headingAs,
  headingClassName,
  id,
  spaceTop,
  title,
}: Props) {
  const Heading = headingAs ?? "h2";
  const hasHeader = Boolean(title || description);
  const content = (
    <MarketingContainer className={containerClassName}>
      {hasHeader && title ? (
        <SectionHeader
          align={headerAlign}
          as={Heading}
          className={headingClassName}
          description={description}
          eyebrow={eyebrow}
          title={title}
        />
      ) : null}

      {hasHeader && !title ? (
        <div className="mk-header">
          <p className="mk-lede">{description}</p>
        </div>
      ) : null}

      {children}
    </MarketingContainer>
  );

  return (
    <section
      className={cn(
        "marketing-section bg-background text-foreground",
        spaceTop && SPACE_TOP_CLASS[spaceTop],
        className,
      )}
      id={id}
    >
      {content}
    </section>
  );
}
