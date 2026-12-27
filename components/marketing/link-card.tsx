import type { ReactNode } from "react";

import { ArrowRight } from "lucide-react";

import { AppLink } from "@/components/shared/app-link";
import { cn } from "@/core/utils/cn";

import { HeadingText } from "./heading-text";

type Props = {
  foot?: ReactNode;
  heading: "h2" | "h3";
  href: string;
  meta?: ReactNode;
  size?: "default" | "lg";
  text?: string;
  title: string;
  wholeText?: boolean;
};

export function LinkCard({
  foot,
  heading: Heading,
  href,
  meta,
  size = "default",
  text,
  title,
  wholeText = false,
}: Props) {
  return (
    <div
      className="group mk-card mk-card-interactive relative isolate flex h-full flex-col gap-2 p-5 [&_a:focus-visible]:scroll-mt-32 [&_a:focus-visible]:scroll-mb-[min(21rem,60svh)]"
      data-slot="link-card"
    >
      {meta ? <div className="mk-caption">{meta}</div> : null}

      <Heading
        className={cn("flex items-start justify-between gap-3 text-balance", size === "lg" ? "mk-heading" : "mk-title")}
      >
        <AppLink
          appearance="unstyled"
          className="min-w-0 wrap-break-word after:absolute after:inset-0 after:z-10"
          href={href}
        >
          <HeadingText text={title} />
        </AppLink>

        {meta ? null : (
          <ArrowRight
            aria-hidden
            className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        )}
      </Heading>

      {text ? <p className={cn("mk-body max-w-(--mk-measure)", !wholeText && "line-clamp-3")}>{text}</p> : null}

      {foot ? <div className="mk-caption mt-auto pt-2">{foot}</div> : null}
    </div>
  );
}
