"use client";

import type { ReactNode } from "react";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

type Props = {
  children: ReactNode;
  className?: string;
  duration?: number;
  show: boolean;
};

export function Reveal({ children, className, duration = 0.25, show }: Props) {
  const shownAtFirstRender = useRef(show);
  const [opened, setOpened] = useState(shownAtFirstRender.current);

  useEffect(() => {
    if (!show) setOpened(false);
  }, [show]);

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          animate={{ height: "auto", opacity: 1 }}
          className={className}
          data-reveal={opened ? "open" : "opening"}
          exit={{ height: 0, opacity: 0 }}
          initial={{ height: 0, opacity: 0 }}
          transition={{ duration }}
          onAnimationComplete={() => setOpened(true)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
