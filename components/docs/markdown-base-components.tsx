import type { MDXComponents } from "mdx/types";
import type { ComponentProps } from "react";

import { AppLink } from "@/components/shared/app-link";
import { MarketingTableFrame } from "@/components/marketing/marketing-table-frame";
import { DocsCodeBlock } from "./docs-code-block";
import { cn } from "@/core/utils/cn";

const LONG_TEXT_CLASS = "max-w-[59ch] text-base/7";

const PAPER_CELL_CLASS = "print:min-w-0 print:px-2 print:hyphens-auto print:[&_:is(a,code)]:wrap-anywhere";

const CELL_CLASS = cn("min-w-24 p-3 align-top text-foreground md:min-w-32.5 md:px-6", PAPER_CELL_CLASS);

export const markdownBaseComponents: Pick<
  MDXComponents,
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "p"
  | "ul"
  | "ol"
  | "a"
  | "blockquote"
  | "code"
  | "pre"
  | "table"
  | "thead"
  | "tbody"
  | "tr"
  | "th"
  | "td"
> = {
  h1: ({ className, children, ...props }) => (
    <h1 className={cn("text-foreground", className)} {...props}>
      {children}
    </h1>
  ),
  h2: ({ className, children, ...props }) => (
    <h2 className={cn("text-x-2xl", className)} {...props}>
      {children}
    </h2>
  ),
  h3: ({ className, children, ...props }) => (
    <h3 className={cn("text-x-xl", className)} {...props}>
      {children}
    </h3>
  ),
  h4: ({ className, children, ...props }) => (
    <h4 className={cn("text-x-lg", className)} {...props}>
      {children}
    </h4>
  ),
  h5: ({ className, children, ...props }) => (
    <h5 className={cn("text-x-md", className)} {...props}>
      {children}
    </h5>
  ),
  h6: ({ className, children, ...props }) => (
    <h6 className={cn("text-x-sm", className)} {...props}>
      {children}
    </h6>
  ),
  p: ({ className, children, ...props }) => (
    <p className={cn(LONG_TEXT_CLASS, className)} {...props}>
      {children}
    </p>
  ),
  ul: ({ className, children, ...props }) => (
    <ul className={cn(LONG_TEXT_CLASS, className)} {...props}>
      {children}
    </ul>
  ),
  ol: ({ className, children, ...props }) => (
    <ol className={cn(LONG_TEXT_CLASS, className)} {...props}>
      {children}
    </ol>
  ),
  a: ({ className, children, ...props }) => (
    <AppLink inheritSize appearance="inline" className={className} {...(props as ComponentProps<typeof AppLink>)}>
      {children}
    </AppLink>
  ),
  blockquote: ({ className, children }) => (
    <div className={cn("rounded-lg border bg-card px-4 py-3 text-sm", className)}>
      <div className="grid justify-items-start gap-3 text-muted-foreground [&_p]:my-0 [&_p]:leading-relaxed">
        {children}
      </div>
    </div>
  ),
  code: ({ className, children, ...props }) => (
    <code className={cn("markdown-code", className)} {...props}>
      {children}
    </code>
  ),
  pre: DocsCodeBlock,
  table: ({ className, children, ...props }) => (
    <MarketingTableFrame className="not-prose my-6">
      <table className={cn("w-full border-separate border-spacing-0 text-sm", className)} {...props}>
        {children}
      </table>
    </MarketingTableFrame>
  ),
  thead: ({ className, children, ...props }) => (
    <thead className={cn("sticky top-[var(--table-sticky-top,0px)] z-10 bg-card", className)} {...props}>
      {children}
    </thead>
  ),
  tbody: ({ className, children, ...props }) => (
    <tbody className={className} {...props}>
      {children}
    </tbody>
  ),
  tr: ({ className, children, ...props }) => (
    <tr className={cn("transition-colors hover:bg-accent", className)} {...props}>
      {children}
    </tr>
  ),
  th: ({ className, children, ...props }) => (
    <th className={cn(CELL_CLASS, "bg-card text-left font-semibold", className)} {...props}>
      {children}
    </th>
  ),
  td: ({ className, children, ...props }) => (
    <td className={cn(CELL_CLASS, "border-t border-border", className)} {...props}>
      {children}
    </td>
  ),
};

export const docsHeadings: Pick<MDXComponents, "h3" | "h4"> = {
  h3: ({ className, children, ...props }) => (
    <h3 className={cn("text-x-lg", className)} {...props}>
      {children}
    </h3>
  ),
  h4: ({ className, children, ...props }) => (
    <h4 className={cn("text-x-md font-medium", className)} {...props}>
      {children}
    </h4>
  ),
};
