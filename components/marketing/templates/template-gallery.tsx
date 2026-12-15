"use client";

import type { TemplateCardData } from "./template-card";

import { Search } from "lucide-react";
import { useState } from "react";

import { MarketingCardGrid } from "@/components/marketing/marketing-card-grid";
import { cn } from "@/core/utils/cn";

import { TemplateCard } from "./template-card";

export type TemplateGalleryLabels = {
  all: string;
  copyPrompt: string;
  filterLabel: string;
  noResults: string;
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

export function TemplateGallery({ families, items, labels }: Props) {
  const [family, setFamily] = useState<string>(ALL);
  const [query, setQuery] = useState("");
  const shown = items.filter((item) => (family === ALL || item.family === family) && matches(item, query));
  const filters = [{ id: ALL, label: labels.all }, ...families];

  return (
    <div data-template-gallery="">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div aria-label={labels.filterLabel} className="flex flex-wrap gap-2" role="group">
          {filters.map((filter) => (
            <button
              key={filter.id}
              aria-pressed={family === filter.id}
              className={cn(
                "mk-chip cursor-pointer",
                family === filter.id && "bg-foreground text-background hover:bg-foreground hover:text-background",
              )}
              type="button"
              onClick={() => setFamily(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <label className="flex h-10 w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm focus-within:ring-2 focus-within:ring-ring/50 lg:max-w-xs">
          <span className="sr-only">{labels.searchLabel}</span>

          <Search aria-hidden className="pointer-events-none size-4 shrink-0 text-subdued" />

          <input
            className="h-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-subdued"
            placeholder={labels.searchPlaceholder}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>

      {shown.length > 0 ? (
        <MarketingCardGrid data-template-results="">
          {shown.map((item) => (
            <TemplateCard key={item.slug} copyLabel={labels.copyPrompt} data={item} worksWith={labels.worksWith} />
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
