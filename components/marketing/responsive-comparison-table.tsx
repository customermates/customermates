"use client";

import type { ReactNode } from "react";

import { Fragment, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Disclosure } from "@/components/shared/disclosure";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/core/utils/cn";
import { MarketingTableFrame } from "@/components/marketing/marketing-table-frame";
import { TextWithMailLink } from "@/components/marketing/text-with-mail-link";

export type ComparisonColumn = {
  key: string;
  header: ReactNode;
  featured?: boolean;
  label?: string;
};

export type ComparisonRow = {
  label: string;
  values: (string | boolean)[];
};

export type ComparisonSection = {
  title?: string;
  phoneTitle?: string;
  rows: ComparisonRow[];
};

export type ResponsiveComparisonTableProps = {
  header?: ReactNode;
  columns: ComparisonColumn[];
  sections: ComparisonSection[];
  sectionsClosedOnPhone?: boolean;
};

function CellValue({ align = "center", value }: { align?: "center" | "start"; value: string | boolean }) {
  const t = useTranslations();

  if (typeof value === "boolean") {
    return (
      <>
        <Icon
          aria-hidden
          className={cn(
            "size-4.5",
            align === "center" ? "mx-auto" : "mt-0.75",
            value ? "text-foreground" : "text-muted-foreground/70",
          )}
          icon={value ? Check : X}
          strokeWidth={value ? 2.25 : 1.75}
        />

        <span className="sr-only">{value ? t("Common.ariaLabels.yes") : t("Common.ariaLabels.no")}</span>
      </>
    );
  }

  return (
    <span className="text-sm leading-6 break-words hyphens-auto text-foreground/90">
      <TextWithMailLink>{value}</TextWithMailLink>
    </span>
  );
}

const FEATURED_CELL =
  "bg-[var(--mk-wash)] shadow-[inset_1.5px_0_0_var(--foreground),inset_-1.5px_0_0_var(--foreground)]";

type MobileRowsProps = {
  className?: string;
  columns: ComparisonColumn[];
  rows: ComparisonRow[];
};

function MobileRows({ className, columns, rows }: MobileRowsProps) {
  return (
    <ul className={cn("divide-y divide-border", className)}>
      {rows.map((row, rowIndex) => (
        <li key={rowIndex} className="p-4">
          <p className="text-sm font-medium text-foreground">{row.label}</p>

          {columns.length === 1 ? (
            <div className="mt-1">
              <CellValue align="start" value={row.values[0]} />
            </div>
          ) : (
            <dl className="mt-3 grid gap-2 max-[22.5rem]:-mx-2">
              {row.values.map((value, valueIndex) => {
                const column = columns[valueIndex];

                return (
                  <div
                    key={column?.key ?? valueIndex}
                    className={cn(
                      "grid grid-cols-[6.5rem_1fr] items-start gap-3 rounded-lg px-3 py-2 max-[22.5rem]:grid-cols-[5.875rem_1fr] max-[22.5rem]:gap-2 max-[22.5rem]:px-2",
                      column?.featured
                        ? "bg-[var(--mk-wash)] ring-[1.5px] ring-foreground ring-inset"
                        : "bg-transparent",
                    )}
                  >
                    <dt className="text-xs leading-6 font-medium text-muted-foreground">
                      {column?.label ?? column?.header}
                    </dt>

                    <dd className="min-w-0">
                      <CellValue align="start" value={value} />
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}

function MobileComparison({
  columns,
  sections,
  sectionsClosedOnPhone,
}: Pick<ResponsiveComparisonTableProps, "columns" | "sections" | "sectionsClosedOnPhone">) {
  return (
    <div className="divide-y divide-border md:hidden" data-comparison-mobile="">
      {sections.map((section, sectionIndex) => {
        const title = section.phoneTitle ?? section.title;

        if (sectionsClosedOnPhone && title) {
          return (
            <Disclosure
              key={sectionIndex}
              className="first:rounded-t-xl last:rounded-b-xl"
              summary={title}
              summaryClassName="font-semibold"
            >
              <MobileRows className="border-t border-border" columns={columns} rows={section.rows} />
            </Disclosure>
          );
        }

        return (
          <div key={sectionIndex}>
            {title ? <p className="bg-card px-4 pt-5 pb-2 text-sm font-semibold text-foreground">{title}</p> : null}

            <MobileRows columns={columns} rows={section.rows} />
          </div>
        );
      })}
    </div>
  );
}

export function ResponsiveComparisonTable({
  header,
  columns,
  sections,
  sectionsClosedOnPhone,
}: ResponsiveComparisonTableProps) {
  const [pinned, setPinned] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(([entry]) => setPinned(!entry.isIntersecting), {
      rootMargin: "-64px 0px 0px 0px",
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  const stickyHeaderEdge = pinned ? "border-b border-border" : "";

  return (
    <MarketingTableFrame className="mk-long-words">
      <div ref={sentinelRef} aria-hidden className="absolute left-0 top-0 size-px" />

      <MobileComparison columns={columns} sections={sections} sectionsClosedOnPhone={sectionsClosedOnPhone} />

      <table className="w-full border-separate border-spacing-0 text-left max-md:hidden">
        <thead className="sticky! top-[var(--table-sticky-top,0px)] z-[27]">
          <tr>
            <th
              className={`min-w-37.5 bg-card px-3 py-5 align-middle text-base font-semibold break-words hyphens-auto lg:px-6 ${stickyHeaderEdge}`}
              scope="col"
            >
              {header}
            </th>

            {columns.map((column) =>
              column.featured ? (
                <th
                  key={column.key}
                  className={cn(
                    "h-px min-w-32.5 bg-card p-0 text-center align-middle text-base font-semibold break-words hyphens-auto",
                    stickyHeaderEdge,
                  )}
                  data-comparison-featured=""
                  scope="col"
                >
                  <div className="flex h-full items-center justify-center rounded-t-xl bg-[color-mix(in_oklab,var(--card),var(--foreground)_3.5%)] px-2 py-5 text-foreground shadow-[inset_1.5px_0_0_var(--foreground),inset_-1.5px_0_0_var(--foreground),inset_0_1.5px_0_var(--foreground)] lg:px-4">
                    {column.header}
                  </div>
                </th>
              ) : (
                <th
                  key={column.key}
                  className={cn(
                    "min-w-32.5 bg-card px-2 py-5 text-center align-middle text-base font-semibold break-words hyphens-auto lg:px-4",
                    stickyHeaderEdge,
                  )}
                  scope="col"
                >
                  {column.header}
                </th>
              ),
            )}
          </tr>
        </thead>

        <tbody>
          {sections.map((section, sectionIndex) => (
            <Fragment key={sectionIndex}>
              {section.title ? (
                <tr>
                  <th
                    className="border-t border-border bg-card px-3 pt-6 pb-3 text-left text-sm font-semibold tracking-tight text-foreground lg:px-6"
                    scope="colgroup"
                  >
                    {section.title}
                  </th>

                  {columns.map((column) => (
                    <td
                      key={column.key}
                      aria-hidden
                      className={cn("border-t border-border bg-card", column.featured && FEATURED_CELL)}
                    />
                  ))}
                </tr>
              ) : null}

              {section.rows.map((row, rowIndex) => {
                const lastRow = sectionIndex === sections.length - 1 && rowIndex === section.rows.length - 1;

                return (
                  <tr key={rowIndex}>
                    <th
                      className="min-w-37.5 border-t border-border px-3 py-3.5 text-left text-sm font-normal text-muted-foreground break-words hyphens-auto lg:px-6"
                      scope="row"
                    >
                      {row.label}
                    </th>

                    {row.values.map((value, valueIndex) => {
                      const featured = columns[valueIndex]?.featured;

                      return (
                        <td
                          key={valueIndex}
                          className={cn(
                            "min-w-32.5 border-t border-border px-2 py-3.5 text-center align-middle lg:px-4",
                            featured && FEATURED_CELL,
                            featured &&
                              lastRow &&
                              "rounded-b-xl shadow-[inset_1.5px_0_0_var(--foreground),inset_-1.5px_0_0_var(--foreground),inset_0_-1.5px_0_var(--foreground)]",
                          )}
                        >
                          <CellValue value={value} />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </MarketingTableFrame>
  );
}
