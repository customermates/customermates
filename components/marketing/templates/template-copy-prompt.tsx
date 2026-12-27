"use client";

import { Check, Clipboard } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Icon } from "@/components/shared/icon";
import { runUserAction } from "@/core/errors/report-application-error";
import { copyToClipboard } from "@/core/utils/clipboard";
import { cn } from "@/core/utils/cn";

export type TemplateCopyPromptLabels = {
  copied: string;
  copy: string;
  failed: string;
  promptLabel: string;
};

type Props = {
  labels: TemplateCopyPromptLabels;
  prompt: string;
};

const RESET_MS = 2500;

export function TemplateCopyPrompt({ labels, prompt }: Props) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function handleCopy() {
    const copied = await copyToClipboard(prompt);
    setStatus(copied ? "copied" : "failed");
    window.setTimeout(() => setStatus("idle"), RESET_MS);
  }

  return (
    <div className="mk-card w-full overflow-hidden print:overflow-visible" data-template-prompt="">
      <div className="p-4">
        <textarea
          readOnly
          aria-label={labels.promptLabel}
          className={cn(
            "block h-112 w-full resize-none rounded-lg border border-border bg-muted p-4 text-left font-mono text-xs leading-relaxed text-foreground print:hidden",
            FOCUS_EDGE_CLASS,
          )}
          value={prompt}
        />

        <p className="hidden whitespace-pre-wrap font-mono text-xs leading-relaxed print:block">{prompt}</p>
      </div>

      <div className="flex items-start gap-3 border-t border-border px-4 py-3">
        <p aria-live="polite" className="min-w-0 flex-1 self-center text-sm text-muted-foreground" role="status">
          {status === "copied" ? labels.copied : status === "failed" ? labels.failed : " "}
        </p>

        <Button className="shrink-0" type="button" onClick={() => runUserAction(handleCopy)}>
          <Icon icon={status === "copied" ? Check : Clipboard} />

          {labels.copy}
        </Button>
      </div>
    </div>
  );
}
