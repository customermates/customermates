"use client";

import type { Ref } from "react";

import { useId } from "react";
import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { HIT_HEIGHT_CLASS } from "@/components/ui/hit-area";
import { cn } from "@/core/utils/cn";

export function LiveDemoOffer({ href, ref }: { href: string; ref?: Ref<HTMLAnchorElement> }) {
  const t = useTranslations();
  const reasonId = useId();

  return (
    <div
      className="absolute inset-x-4 bottom-4 z-10 flex flex-col gap-3 rounded-xl border border-border-strong bg-background/95 p-4 shadow-lg backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between"
      role="status"
    >
      <p className="max-w-xl text-xs leading-5 text-muted-foreground" id={reasonId}>
        {t("BrowserFrame.slow")}
      </p>

      <a
        ref={ref}
        aria-describedby={reasonId}
        className={cn(
          HIT_HEIGHT_CLASS,
          "inline-flex shrink-0 items-center gap-1 text-xs font-medium text-foreground hover:underline",
        )}
        href={href}
        rel="nofollow noopener noreferrer"
        target="_blank"
      >
        {t("BrowserFrame.open")}

        <ArrowUpRight aria-hidden className="size-3" />
      </a>
    </div>
  );
}
