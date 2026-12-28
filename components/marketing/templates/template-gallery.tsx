"use client";

import type { TemplateCardData } from "./template-card";

import { Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { MarketingCardGrid } from "@/components/marketing/marketing-card-grid";
import { FOCUS_FRAME_CLASS, FOCUS_IN_FRAME_CLASS } from "@/components/ui/focus-line";
import { cn } from "@/core/utils/cn";

import { TemplateCard } from "./template-card";

export type TemplateGalleryLabels = {
  all: string;
  filterLabel: string;
  noResults: string;
  open: string;
  searchLabel: string;
  searchPlaceholder: string;
  worksWith: string;
};

type Props = {
  families: { id: string; label: string }[];
  items: TemplateCardData[];
  labels: TemplateGalleryLabels;
};

const ALL = "all";

function matches(item: TemplateCardData, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [item.name, item.summary, item.familyLabel].some((text) => text.toLocaleLowerCase().includes(needle));
}

function keepInAddress(name: "area" | "search", value: string) {
  const address = new URL(window.location.href);
  if (value) address.searchParams.set(name, value);
  else address.searchParams.delete(name);
  window.history.replaceState(null, "", address);
}

function AddressReader({ onAddress }: { onAddress: (address: URLSearchParams) => void }) {
  const searchParams = useSearchParams();

  useEffect(() => onAddress(new URLSearchParams(window.location.search)), [searchParams]);

  return null;
}

export function TemplateGallery({ families, items, labels }: Props) {
  const [family, setFamily] = useState<string>(ALL);
  const [query, setQuery] = useState("");

  function showWhatTheAddressSays(address: URLSearchParams) {
    const area = address.get("area") ?? ALL;
    setFamily(families.some(({ id }) => id === area) ? area : ALL);
    setQuery(address.get("search") ?? "");
  }

  const shown = items.filter((item) => (family === ALL || item.family === family) && matches(item, query));
  const filters = [{ id: ALL, label: labels.all }, ...families];

  return (
    <div data-template-gallery="">
      <Suspense>
        <AddressReader onAddress={showWhatTheAddressSays} />
      </Suspense>

      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div aria-label={labels.filterLabel} className="flex flex-wrap gap-2" role="group">
          {filters.map((filter) => (
            <button
              key={filter.id}
              aria-pressed={family === filter.id}
              className="mk-chip cursor-pointer"
              type="button"
              onClick={() => {
                setFamily(filter.id);
                keepInAddress("area", filter.id === ALL ? "" : filter.id);
              }}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <label
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-base md:text-sm lg:max-w-xs",
            FOCUS_FRAME_CLASS,
          )}
        >
          <span className="sr-only">{labels.searchLabel}</span>

          <Search aria-hidden className="pointer-events-none size-4 shrink-0 text-subdued" />

          <input
            className={cn(
              "h-full min-w-0 flex-1 bg-transparent text-foreground placeholder:text-subdued",
              FOCUS_IN_FRAME_CLASS,
            )}
            placeholder={labels.searchPlaceholder}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              keepInAddress("search", event.target.value);
            }}
          />
        </label>
      </div>

      {shown.length > 0 ? (
        <MarketingCardGrid data-template-results="">
          {shown.map((item) => (
            <TemplateCard key={item.slug} data={item} openLabel={labels.open} worksWith={labels.worksWith} />
          ))}
        </MarketingCardGrid>
      ) : (
        <p className="py-12 text-center text-sm text-muted-foreground" role="status">
          {labels.noResults}
        </p>
      )}
    </div>
  );
}
