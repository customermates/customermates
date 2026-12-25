"use client";

import type { ComponentProps, ReactNode } from "react";

import { Check, Clipboard, X } from "lucide-react";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/core/utils/cn";
import { copyToClipboard } from "@/core/utils/clipboard";
import { runUserAction } from "@/core/errors/report-application-error";

function CodeCopyButton({ className }: { className?: string }) {
  const t = useTranslations();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function handleCopy() {
    const pre = anchorRef.current?.closest("figure")?.querySelector("pre");
    if (!pre) return;

    const clone = pre.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".nd-copy-ignore").forEach((node) => node.replaceWith("\n"));

    const copied = await copyToClipboard(clone.textContent ?? "");

    setStatus(copied ? "copied" : "failed");
    window.setTimeout(() => setStatus("idle"), 2000);
  }

  return (
    <span ref={anchorRef} className={className}>
      <Button
        aria-label={status === "failed" ? t("DocsPage.copyFailed") : t("Common.actions.copy")}
        size="icon-sm"
        type="button"
        variant="ghost"
        onClick={() => runUserAction(handleCopy)}
      >
        <Icon icon={status === "copied" ? Check : status === "failed" ? X : Clipboard} />
      </Button>
    </span>
  );
}

const CUT_CODE_FADE_CLASS = "max-md:mask-r-from-[calc(100%-var(--padding-right))] focus-visible:mask-none";

const PLAIN_TEXT_CLASS =
  "max-md:w-auto max-md:whitespace-pre-wrap max-md:[--padding-right:calc(var(--spacing)*10)] max-md:*:text-sm!";

const PAPER_FRAME_CLASS = "print:max-h-none print:mask-none";

const PAPER_CODE_CLASS = "print:w-auto print:whitespace-pre-wrap print:wrap-anywhere";

type Props = ComponentProps<"pre"> & { "data-language"?: string };

export function DocsCodeBlock(props: Props) {
  const renderActions = ({ className }: { className?: string; children?: ReactNode }) => (
    <CodeCopyButton className={cn(className, "print:hidden")} />
  );

  return (
    <CodeBlock
      {...props}
      Actions={renderActions}
      allowCopy={false}
      viewportProps={{ className: cn("rounded-[inherit]", CUT_CODE_FADE_CLASS, PAPER_FRAME_CLASS, FOCUS_EDGE_CLASS) }}
    >
      <Pre className={cn(props["data-language"] === "text" && PLAIN_TEXT_CLASS, PAPER_CODE_CLASS)}>
        {props.children}
      </Pre>
    </CodeBlock>
  );
}
