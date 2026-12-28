import type { TOCItemType } from "fumadocs-core/toc";

import { useTranslations } from "next-intl";

import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";

import { Disclosure } from "./disclosure";

const INDENT_CLASSES = ["ps-4", "ps-8", "ps-12"];

type Props = {
  className?: string;
  items: TOCItemType[];
};

export function TocDisclosure({ className, items }: Props) {
  const t = useTranslations();
  if (items.length === 0) return null;

  const topDepth = Math.min(...items.map((item) => item.depth));

  return (
    <Disclosure
      className={cn("rounded-xl border border-border bg-card lg:hidden print:hidden", className)}
      summary={t("Common.onThisPage")}
    >
      <nav aria-label={t("Common.onThisPage")} className="pb-2">
        <ul>
          {items.map((item) => (
            <li key={item.url}>
              <a
                className={cn(
                  "block rounded-lg py-2 pe-4 text-sm text-subdued no-underline hover:text-foreground",
                  INDENT_CLASSES[Math.min(item.depth - topDepth, INDENT_CLASSES.length - 1)],
                  FOCUS_EDGE_CLASS,
                )}
                href={item.url}
              >
                {item.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </Disclosure>
  );
}
