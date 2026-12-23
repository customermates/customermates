import type { ReactNode } from "react";

import { cn } from "@/core/utils/cn";

export const SETTINGS_PAGE_CLASS = "flex w-full max-w-3xl flex-col gap-8";

export function SettingsPage({ children }: { children: ReactNode }) {
  return <div className={cn(SETTINGS_PAGE_CLASS, "animate-page-result-in motion-reduce:animate-none")}>{children}</div>;
}
