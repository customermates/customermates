"use client";

import type { PublicFormTabStore } from "./public-form-tab.store";

import { Code, Copy, ExternalLink } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { CopyableCode } from "@/components/shared/copyable-code";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { copyToClipboard } from "@/core/utils/clipboard";
import { cn } from "@/core/utils/cn";

type State = "draft" | "live" | "paused";

function StatusDot({ state }: { state: State }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        state === "live" ? "bg-success" : state === "paused" ? "bg-warning" : "bg-muted-foreground/50",
      )}
    />
  );
}

function NotLiveYet() {
  const t = useTranslations();

  return (
    <div
      className="flex flex-col gap-1 rounded-lg border border-dashed border-border bg-card p-4"
      data-form-state="draft"
      id="public-form-status"
    >
      <div className="flex items-center gap-2">
        <StatusDot state="draft" />

        <span className="text-sm font-semibold">{t("PublicForm.builder.notLiveTitle")}</span>
      </div>

      <p className="text-sm text-muted-foreground">{t("PublicForm.builder.notLiveBody")}</p>
    </div>
  );
}

export const PublicFormStatus = observer(function PublicFormStatus({ store }: { store: PublicFormTabStore }) {
  const t = useTranslations();
  const { editor, draft } = store;
  const form = editor?.form;
  if (!editor || !draft) return null;
  if (!form) return <NotLiveYet />;

  const state: State = draft.enabled ? "live" : "paused";
  const usage = form.usage;
  const formSubmissions = t("PublicForm.builder.submissions", { count: form.submissionCount });
  const usageText =
    usage.monthlyLimit === null
      ? formSubmissions
      : `${formSubmissions} · ${t("PublicForm.builder.usageLimited", { count: usage.submissionsThisMonth, limit: usage.monthlyLimit })}`;

  const copyLink = () => {
    copyToClipboard(form.url)
      .then((copied) => {
        if (copied) toast.success(t("PublicForm.dialog.linkCopied"));
      })
      .catch(reportApplicationError);
  };

  return (
    <div
      className="flex flex-col gap-3.5 rounded-lg border border-border bg-card p-4"
      data-form-state={state}
      id="public-form-status"
    >
      {store.justPublished ? (
        <p className="text-sm font-medium text-success-soft-foreground" id="public-form-published" role="status">
          {t("PublicForm.builder.publishedNotice")}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <StatusDot state={state} />

        <p className="min-w-0 flex-1 truncate text-sm">
          <span className="font-semibold">
            {state === "live" ? t("PublicForm.builder.stateLive") : t("PublicForm.builder.statePaused")}
          </span>

          <span className="text-muted-foreground" id="public-form-usage">
            {` · ${usageText}`}
          </span>
        </p>

        <Label className="hidden text-xs font-normal text-muted-foreground sm:inline" htmlFor="public-form-enabled">
          {t("PublicForm.builder.enabled")}
        </Label>

        <Switch
          aria-label={t("PublicForm.builder.enabled")}
          checked={draft.enabled}
          id="public-form-enabled"
          onCheckedChange={(checked) => store.patch({ enabled: checked })}
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center" id="public-form-links">
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              className="flex h-8 min-w-0 flex-1 items-center rounded-md border border-input bg-background px-3 font-mono text-xs"
              data-value={form.url}
              id="public-form-link"
            >
              <span className="truncate">{form.url}</span>
            </div>
          </TooltipTrigger>

          <TooltipContent className="font-mono break-all">
            {form.url}
          </TooltipContent>
        </Tooltip>

        <div className="grid grid-cols-3 gap-2 sm:flex">
          <Button id="public-form-copy-link" size="sm" type="button" variant="secondary" onClick={copyLink}>
            <Copy aria-hidden className="size-4" />

            {t("PublicForm.builder.copyLink")}
          </Button>

          <Button asChild id="public-form-open-link" size="sm" variant="secondary">
            <a href={form.url} rel="noopener noreferrer" target="_blank">
              <ExternalLink aria-hidden className="size-4" />

              {t("PublicForm.builder.openLink")}
            </a>
          </Button>

          <Button
            aria-expanded={store.embedOpen}
            id="public-form-embed-toggle"
            size="sm"
            type="button"
            variant="secondary"
            onClick={store.toggleEmbed}
          >
            <Code aria-hidden className="size-4" />

            {t("PublicForm.builder.embedShort")}
          </Button>
        </div>
      </div>

      {store.embedOpen ? (
        <div className="flex flex-col gap-1.5">
          <Label>{t("PublicForm.builder.embed")}</Label>

          <CopyableCode anchorId="public-form-copy-embed" id="public-form-embed" value={form.embedSnippet} />
        </div>
      ) : null}

      {usage.badge ? <p className="text-xs text-muted-foreground">{t("PublicForm.builder.badgeNote")}</p> : null}
    </div>
  );
});
