import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { ProtectedFrame } from "../w/[workspace]/protected-frame";

import { getGetOperatorConsoleVisibilityInteractor } from "@/core/di";
import { APP_TITLE } from "@/core/navigation/next/page-title";

export const metadata: Metadata = {
  title: APP_TITLE,
  robots: {
    follow: false,
    index: false,
    noarchive: true,
    nosnippet: true,
  },
};

export default async function OperatorLayout({ children }: { children: React.ReactNode }) {
  if (!(await getGetOperatorConsoleVisibilityInteractor().invoke())) notFound();

  return <ProtectedFrame>{children}</ProtectedFrame>;
}
