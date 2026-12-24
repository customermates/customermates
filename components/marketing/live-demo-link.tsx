import { ArrowUpRight } from "lucide-react";

import { FOCUS_GROUP_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";

type Props = {
  embed: boolean;
  href: string;
  label: string;
};

export function LiveDemoLink({ embed, href, label }: Props) {
  return (
    <a
      data-live-demo-link
      className={cn(
        "group absolute inset-0 z-10 flex items-end justify-center p-4 no-underline outline-none max-sm:bg-[linear-gradient(to_top,color-mix(in_oklab,var(--background)_88%,transparent),transparent_30%)]",
        embed && "lg:hidden lg:noscript:flex",
      )}
      href={href}
      rel="nofollow noopener noreferrer"
      target="_blank"
    >
      <span
        className={cn(
          "mk-glass inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-foreground shadow-md",
          FOCUS_GROUP_CLASS,
        )}
      >
        {label}

        <ArrowUpRight aria-hidden className="size-4" />
      </span>
    </a>
  );
}
