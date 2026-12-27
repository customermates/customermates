"use client";

import { BarePage } from "@/app/components/navigation/bare-page";
import { UnexpectedErrorToaster } from "@/components/shared/unexpected-error-toaster";
import { Toaster } from "@/components/ui/sonner";
import { useRefreshOnTabReturn } from "@/hooks/use-refresh-on-tab-return";

export function VisitorShell({ children }: { children: React.ReactNode }) {
  useRefreshOnTabReturn();

  return (
    <BarePage>
      {children}

      <Toaster />

      <UnexpectedErrorToaster />
    </BarePage>
  );
}
