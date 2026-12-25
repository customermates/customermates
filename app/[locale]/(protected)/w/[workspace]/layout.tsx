import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { ProtectedFrame } from "./protected-frame";

import { APP_TITLE } from "@/core/navigation/next/page-title";
import { isWorkspaceSlugSegment } from "@/core/navigation/workspace-paths";
import { rememberRequestedWorkspace } from "@/features/workspace/next/workspace-visit";

export const metadata: Metadata = { title: APP_TITLE };

type Props = {
  children: React.ReactNode;
  params: Promise<{ workspace: string }>;
};

export default async function WorkspaceLayout({ children, params }: Props) {
  const { workspace } = await params;
  if (!isWorkspaceSlugSegment(workspace)) notFound();

  await rememberRequestedWorkspace(workspace);

  return <ProtectedFrame>{children}</ProtectedFrame>;
}
