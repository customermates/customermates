"use client";

import type { ReactNode, Ref } from "react";
import type { DocsSearch } from "./use-docs-search";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";

import { Input } from "@/components/ui/input";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { DEFAULT_LOCALE } from "@/i18n/locale-registry";
import { IntlLink, usePathname, useRouter } from "@/i18n/navigation";

import { useDocsSearch } from "./use-docs-search";

const ROW_CLASS = cn(
  "block rounded-md px-2 py-1.5 wrap-break-word no-underline hover:bg-hover aria-[current=page]:bg-selected",
  FOCUS_EDGE_CLASS,
);

type FieldProps = {
  className?: string;
  docs: DocsSearch;
  label: string;
  ref?: Ref<HTMLInputElement>;
  onNavigate?: () => void;
};

export function DocsSearchField({ className, docs, label, ref, onNavigate }: FieldProps) {
  const router = useRouter();

  async function openFirstHit(field: HTMLInputElement) {
    const query = field.value;
    const hit = await docs.findFirst(query);
    if (!hit || field.value !== query || document.activeElement !== field) return;
    router.push(hit.target);
    onNavigate?.();
  }

  return (
    <div className={cn("relative", className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />

      <Input
        ref={ref}
        aria-label={label}
        autoComplete="off"
        className="h-full pl-8.5"
        enterKeyHint="go"
        placeholder={label}
        type="search"
        value={docs.query}
        onChange={(event) => docs.search(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          runUserAction(() => openFirstHit(event.currentTarget));
        }}
      />
    </div>
  );
}

type HitsProps = {
  className?: string;
  docs: DocsSearch;
  onNavigate?: () => void;
};

export function DocsSearchHits({ className, docs, onNavigate }: HitsProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const { failed, hits } = docs;
  const found = hits !== null && hits.length > 0;
  const isMessageShown = failed || hits?.length === 0;

  return (
    <>
      <p
        className={isMessageShown ? cn("px-2 py-1.5 text-sm text-muted-foreground", className) : "sr-only"}
        role="status"
      >
        {failed
          ? t("DocsSidebar.searchFailed")
          : hits && (found ? t("DocsSidebar.searchCount", { count: hits.length }) : t("DocsSidebar.searchEmpty"))}
      </p>

      {found && (
        <ul className={cn("flex flex-col gap-1", className)} data-docs-search-hits="">
          {hits.map(({ group, headings, kind, name, path, title }) => (
            <li key={path}>
              <IntlLink
                aria-current={pathname === path ? "page" : undefined}
                className={ROW_CLASS}
                href={path}
                prefetch={false}
                onClick={onNavigate}
              >
                <span
                  className="block text-sm font-medium text-foreground"
                  lang={kind === "endpoint" ? DEFAULT_LOCALE : undefined}
                >
                  {name}
                </span>

                <span className="block text-xs text-muted-foreground">
                  {kind === "endpoint" ? t("DocsSidebar.openapi") : title}

                  {kind === "endpoint" && group && (
                    <>
                      {" · "}

                      <span lang={DEFAULT_LOCALE}>{group}</span>
                    </>
                  )}
                </span>
              </IntlLink>

              {headings.length > 0 && (
                <ul className="ms-2 border-s border-border ps-1">
                  {headings.map((heading) => (
                    <li key={heading.anchor}>
                      <IntlLink
                        className={cn(ROW_CLASS, "text-sm text-subdued hover:text-foreground")}
                        href={`${path}#${heading.anchor}`}
                        prefetch={false}
                        onClick={onNavigate}
                      >
                        {heading.title}
                      </IntlLink>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function ApiOverviewSearch({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const docs = useDocsSearch("endpoint");

  return (
    <div className="flex flex-col gap-4">
      <DocsSearchField
        className="h-10 w-full max-w-xl print:hidden"
        docs={docs}
        label={t("DocsSidebar.searchApiLabel")}
      />

      <DocsSearchHits docs={docs} />

      <div hidden={docs.hits !== null}>{children}</div>
    </div>
  );
}
