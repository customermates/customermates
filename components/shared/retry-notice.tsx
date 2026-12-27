"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { cn } from "@/core/utils/cn";

export function RetryNotice({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry: () => void;
  className?: string;
}) {
  const t = useTranslations();
  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-sm", className)} role="alert">
      <span>{message}</span>

      <Button size="sm" variant="secondary" onClick={onRetry}>
        {t("ErrorCard.retry")}
      </Button>
    </div>
  );
}
