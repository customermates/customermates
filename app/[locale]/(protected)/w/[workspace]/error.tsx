"use client";

import type { ComponentProps } from "react";

import ErrorPage from "@/app/[locale]/error";
import { useHeadedByPage } from "@/components/layout/use-headed-by-page";

export default function WorkspaceErrorPage(props: ComponentProps<typeof ErrorPage>) {
  useHeadedByPage();

  return <ErrorPage {...props} />;
}
