"use client";

import type { ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

import { currentOrigin, rememberLoadedRemoteImage, remoteImageHost, shouldLoadImageSource } from "./remote-image";

const subscribeToNothing = () => () => {};

export function MarkdownImage({ src, alt }: ComponentProps<"img"> & ExtraProps) {
  const t = useTranslations();
  const origin = useSyncExternalStore(subscribeToNothing, currentOrigin, () => null);
  const [loaded, setLoaded] = useState(false);
  const source = typeof src === "string" ? src : "";
  if (!source) return null;

  if (loaded || shouldLoadImageSource(source, origin)) {
    // eslint-disable-next-line @next/next/no-img-element -- rich text images come from any address the author chose
    return <img alt={alt ?? ""} src={source} />;
  }

  return (
    <button
      data-remote-image
      className="not-prose inline rounded-md border border-dashed border-border px-3 py-1 text-sm break-all text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      type="button"
      onClick={() => {
        rememberLoadedRemoteImage(source);
        setLoaded(true);
      }}
    >
      {t("Editor.loadRemoteImage", { host: remoteImageHost(source) })}
    </button>
  );
}

export const markdownImageComponents = { img: MarkdownImage };
