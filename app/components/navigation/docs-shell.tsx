"use client";

import type { AppMode } from "@/core/config/environment";

import { useRef } from "react";

import { useReadingPosition } from "./use-reading-position";

import { DocsSidebar } from "@/app/[locale]/(static)/docs/components/docs-sidebar";
import { DocsTopBar } from "@/app/[locale]/(static)/docs/components/docs-topbar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { usePathname } from "@/i18n/navigation";

type Props = {
  appMode: AppMode;
  children: React.ReactNode;
};

export function DocsShell({ appMode, children }: Props) {
  const pathname = usePathname();
  const columnRef = useRef<HTMLElement>(null);
  const rememberPosition = useReadingPosition(
    pathname,
    () => columnRef.current?.querySelector<HTMLElement>("#scroll-container") ?? null,
  );

  return (
    <SidebarProvider className="print:block print:h-auto">
      <DocsSidebar />

      <SidebarInset
        ref={columnRef}
        className="min-w-0 overflow-y-auto overflow-x-clip print:block print:overflow-visible print:[&_#scroll-container]:block print:[&_#scroll-container]:overflow-visible"
        onScrollCapture={rememberPosition}
      >
        <DocsTopBar appMode={appMode} />

        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
