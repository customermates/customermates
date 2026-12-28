"use client";

import type { ReactNode } from "react";

import { useTranslations } from "next-intl";

import { ShortcutKeys } from "@/components/keyboard/shortcut-keys";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/core/utils/cn";

type Props = {
  children?: ReactNode;
  actions?: ReactNode;
  navigationDisabled?: boolean;
};

export function ShellHeader({ children, actions, navigationDisabled = false }: Props) {
  const t = useTranslations();

  return (
    <header className="@container/topbar sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-border bg-background md:rounded-t-xl">
      <div
        className={cn(
          "flex flex-1 min-w-0 items-center gap-2 ps-[calc(1rem+var(--safe-left,0px))]",
          !actions && "pe-[calc(1rem+var(--safe-right,0px))]",
        )}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <SidebarTrigger aria-disabled={navigationDisabled} className="-ml-1" id="sidebar-trigger" />
          </TooltipTrigger>

          <TooltipContent className="flex items-center gap-2">
            {t("Common.sidebar.toggle")}

            <ShortcutKeys id="toggleSidebar" />
          </TooltipContent>
        </Tooltip>

        {children && (
          <>
            <Separator
              className="bg-border has-[+[data-narrow-hidden]]:max-[22.5rem]:hidden sm:mr-2 data-[orientation=vertical]:h-4"
              orientation="vertical"
            />

            {children}
          </>
        )}
      </div>

      {actions && (
        <div className="flex shrink-0 items-center gap-2 pe-[calc(1rem+var(--safe-right,0px))]">{actions}</div>
      )}
    </header>
  );
}
