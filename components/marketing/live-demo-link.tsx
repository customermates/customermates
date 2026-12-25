import type { ReactNode, Ref } from "react";

import { ArrowUpRight, MousePointerClick } from "lucide-react";

import { FOCUS_GROUP_CLASS } from "@/components/ui/focus-line";
import { ButtonSpinner } from "@/components/ui/spinner";
import { cn } from "@/core/utils/cn";

const AREA_CLASS = "group z-10 flex items-end justify-center p-4 outline-none";

function LiveDemoPill({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span
      className={cn(
        "mk-glass inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-foreground shadow-md",
        FOCUS_GROUP_CLASS,
      )}
    >
      {label}

      {icon}
    </span>
  );
}

type LinkProps = {
  embed: boolean;
  href: string;
  label: string;
};

export function LiveDemoLink({ embed, href, label }: LinkProps) {
  return (
    <a
      data-live-demo-link
      className={cn(
        AREA_CLASS,
        "absolute inset-0 no-underline max-sm:bg-[linear-gradient(to_top,color-mix(in_oklab,var(--background)_88%,transparent),transparent_30%)]",
        embed && "lg:hidden lg:noscript:flex",
      )}
      href={href}
      rel="nofollow noopener noreferrer"
      target="_blank"
    >
      <LiveDemoPill icon={<ArrowUpRight aria-hidden className="size-4" />} label={label} />
    </a>
  );
}

type ButtonProps = {
  isLoading: boolean;
  label: string;
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
};

export function LiveDemoButton({ isLoading, label, ref, onClick }: ButtonProps) {
  return (
    <button
      ref={ref}
      data-live-demo-button
      aria-busy={isLoading || undefined}
      className={cn(AREA_CLASS, "absolute inset-0 cursor-pointer max-lg:hidden noscript:hidden")}
      type="button"
      onClick={onClick}
    >
      <LiveDemoPill
        icon={isLoading ? <ButtonSpinner className="size-4" /> : <MousePointerClick aria-hidden className="size-4" />}
        label={label}
      />
    </button>
  );
}
