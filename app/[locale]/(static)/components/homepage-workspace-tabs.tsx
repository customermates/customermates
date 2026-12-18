"use client";

import type { ReactNode } from "react";

import { useState } from "react";

import { useMarketingTabs } from "@/components/marketing/use-marketing-tabs";
import { cn } from "@/core/utils/cn";

type Props = {
  label: string;
  labels: string[];
  panels: ReactNode[];
};

export function HomepageWorkspaceTabs({ label, labels, panels }: Props) {
  const [active, setActive] = useState(0);
  const { onTabKeyDown, panelId, tabId, tabRef } = useMarketingTabs(labels.length, setActive);

  return (
    <div>
      <div
        aria-label={label}
        className="mx-auto grid max-w-[24rem] grid-cols-2 gap-2 sm:flex sm:max-w-none sm:flex-wrap sm:justify-center"
        role="tablist"
      >
        {labels.map((name, index) => (
          <button
            key={name}
            ref={tabRef(index)}
            aria-controls={panelId(index)}
            aria-selected={index === active}
            className={cn("homepage-tab truncate", index === active && "homepage-tab-active")}
            id={tabId(index)}
            role="tab"
            tabIndex={index === active ? 0 : -1}
            type="button"
            onClick={() => setActive(index)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {name}
          </button>
        ))}
      </div>

      {panels.map((panel, index) => (
        <div
          key={labels[index]}
          aria-labelledby={tabId(index)}
          hidden={index !== active}
          id={panelId(index)}
          role="tabpanel"
        >
          {index === active ? panel : null}
        </div>
      ))}
    </div>
  );
}
