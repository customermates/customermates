"use client";

import { ErrorPageView } from "@/components/shared/error-page-view";
import { publicPageHomeHref } from "@/components/shared/public-page-home-href";
import { useRootStore } from "@/core/stores/root-store.provider";

type Props = {
  title: string;
  subtitle: string;
  body: string;
  homeLabel: string;
};

export function UnavailableCard({ title, subtitle, body, homeLabel }: Props) {
  const { appMode } = useRootStore();

  return (
    <ErrorPageView
      backHref={publicPageHomeHref(appMode)}
      backLabel={homeLabel}
      body={body}
      subtitle={subtitle}
      title={title}
    />
  );
}
