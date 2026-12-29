"use client";

import type { ReactNode } from "react";

import { useLayoutEffect, useRef, useState } from "react";

import { Disclosure } from "@/components/shared/disclosure";

const openGroups = new Set<string>();

type Props = {
  children: ReactNode;
  count: number;
  id: string;
  title: string;
};

export function ApiGroup({ children, count, id, title }: Props) {
  const boxRef = useRef<HTMLDetailsElement>(null);
  const [wasOpen] = useState(() => openGroups.has(id));

  useLayoutEffect(() => {
    const box = boxRef.current;
    return () => {
      if (box?.open) openGroups.add(id);
      else openGroups.delete(id);
    };
  }, [id]);

  return (
    <Disclosure
      ref={boxRef}
      className="scroll-mt-4 rounded-xl border border-border bg-card"
      defaultOpen={wasOpen}
      id={id}
      summary={
        <>
          <h2 className="min-w-0 grow text-x-md">{title}</h2>

          <span className="font-normal text-subdued tabular-nums">{count}</span>
        </>
      }
    >
      {children}
    </Disclosure>
  );
}
