"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

export const MAIN_CONTENT_ID = "main-content";

function focusMainContent() {
  const main = document.getElementById(MAIN_CONTENT_ID);
  if (!main) return false;

  const release = () => {
    if (document.activeElement === main) return;
    main.removeEventListener("blur", release);
    main.removeAttribute("tabindex");
  };
  main.tabIndex = -1;
  main.addEventListener("blur", release);
  main.focus({ preventScroll: true });
  return true;
}

export function SkipLink() {
  const t = useTranslations();

  return (
    <Button
      asChild
      className="absolute top-[calc(0.5rem+var(--safe-top))] left-[calc(0.5rem+var(--safe-left))] z-30 transition-none not-focus:sr-only"
    >
      <a
        href={`#${MAIN_CONTENT_ID}`}
        onClick={(event) => {
          if (focusMainContent()) event.preventDefault();
        }}
      >
        {t("Common.sidebar.skip")}
      </a>
    </Button>
  );
}
