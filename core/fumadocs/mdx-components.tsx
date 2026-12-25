import type { MDXComponents } from "mdx/types";
import type { ComponentProps, ReactNode } from "react";

import defaultMdxComponents from "fumadocs-ui/mdx";

import { docsHeadings, markdownBaseComponents } from "@/components/docs/markdown-base-components";
import { McpInstallSnippet } from "@/components/docs/mcp-install-snippet";
import { StatusAvailable, StatusPartial, StatusUnavailable } from "@/components/docs/status-icon";
import {
  AcquisitionCallout,
  ArticleSummary,
  ProofItem,
  ProofRail,
  SummaryItem,
} from "@/components/marketing/article-blocks";
import { Faq, FaqItem } from "@/components/marketing/faq";
import { ProductDemo } from "@/components/marketing/product-demo";
import { Step, Steps } from "@/components/marketing/process-steps";
import { SwitchKit } from "@/components/marketing/templates/switch-kit";
import { APP_LINK_SCHEME, publicAppLinkHref } from "@/features/docs/app-links";

function ProgressSteps(props: ComponentProps<typeof Steps>) {
  return <Steps data-step-progress {...props} />;
}

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    ...markdownBaseComponents,
    AcquisitionCallout,
    ArticleSummary,
    Faq,
    FaqItem,
    ProductDemo,
    ProofItem,
    ProofRail,
    Step,
    Steps: ProgressSteps,
    SummaryItem,
    SwitchKit,
    StatusAvailable,
    StatusPartial,
    StatusUnavailable,
    ...components,
  };
}

function DocsLink({ href, ...props }: ComponentProps<"a">) {
  const Link = markdownBaseComponents.a as (props: ComponentProps<"a">) => ReactNode;
  if (!href?.startsWith(APP_LINK_SCHEME)) return <Link href={href} {...props} />;
  return <Link href={publicAppLinkHref(href)} rel="nofollow" {...props} />;
}

export function getDocsMDXComponents(components?: MDXComponents): MDXComponents {
  return getMDXComponents({ ...docsHeadings, McpInstallSnippet, a: DocsLink, ...components });
}
