"use client";

import type { ReactNode } from "react";

import { useId, useState } from "react";

import { cn } from "@/core/utils/cn";

type Props = {
  label: string;
  labels: string[];
  panels: ReactNode[];
};

export function HomepageWorkspaceTabs({ label, labels, panels }: Props) {
  const [active, setActive] = useState(0);
  const baseId = useId();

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
            aria-controls={`${baseId}-panel-${index}`}
            aria-selected={index === active}
            className={cn("homepage-tab truncate", index === active && "homepage-tab-active")}
            id={`${baseId}-tab-${index}`}
            role="tab"
            type="button"
            onClick={() => setActive(index)}
          >
            {name}
          </button>
        ))}
      </div>

      {panels.map((panel, index) => (
        <div
          key={labels[index]}
          aria-labelledby={`${baseId}-tab-${index}`}
          hidden={index !== active}
          id={`${baseId}-panel-${index}`}
          role="tabpanel"
        >
          {index === active ? panel : null}
        </div>
      ))}
    </div>
  );
}
