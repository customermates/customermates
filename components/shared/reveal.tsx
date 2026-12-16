"use client";

import type { ReactNode } from "react";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

type Props = {
  children: ReactNode;
  className?: string;
  duration?: number;
  show: boolean;
};

const OPEN = { height: "auto", opacity: 1 } as const;

export function Reveal({ children, className, duration = 0.25, show }: Props) {
  const [opened, setOpened] = useState(show);

  useEffect(() => {
    if (!show) setOpened(false);
  }, [show]);

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          animate={OPEN}
          className={className}
          data-reveal-state={opened ? "open" : "opening"}
          exit={{ height: 0, opacity: 0 }}
          initial={{ height: 0, opacity: 0 }}
          transition={{ duration }}
          onAnimationComplete={(definition) => {
            if (typeof definition === "object" && "opacity" in definition && definition.opacity === OPEN.opacity)
              setOpened(true);
          }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
