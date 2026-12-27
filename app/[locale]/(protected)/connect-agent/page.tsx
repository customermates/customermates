import { setRequestLocale } from "next-intl/server";

import { ConnectAgentCard } from "./connect-agent-card";

import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { agentStartUrl } from "@/core/agent-start/agent-start-guide";
import { getGetOwnListImportInteractor, getListMyWorkspacesInteractor } from "@/core/di";
import { withWorkspaceHref } from "@/core/navigation/workspace-paths";
import { NOINDEX_NOFOLLOW_METADATA } from "@/core/seo/noindex-metadata";
import { env } from "@/env";
import { buildLocalePath } from "@/i18n/locale-paths";
import { MCP_ENDPOINT_PATH } from "@/features/auth/mcp-resource";
import { requireAccess } from "@/features/auth/next/require";
import { resolveRequestAccountState } from "@/features/auth/next/resolve-account-state";

export const metadata = NOINDEX_NOFOLLOW_METADATA;

type Props = {
  params: Promise<{ locale: string }>;
};

export default async function ConnectAgentPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { sessionUser, state } = await resolveRequestAccountState();
  const beforeWorkspace = state === "unauthenticated" || state === "unregistered";
  if (!beforeWorkspace) await requireAccess();

  const [{ data: workspaces }, ownList] = await Promise.all([
    getListMyWorkspacesInteractor().invoke(),
    beforeWorkspace ? null : getGetOwnListImportInteractor().invoke(),
  ]);
  const slug = workspaces.find((workspace) => workspace.isCurrent)?.slug;
  const importHref = ownList?.ok && ownList.data ? withWorkspaceHref(ownList.data, slug) : null;
  const baseUrl = env.BASE_URL.replace(/\/+$/u, "");

  return (
    <CenteredCardPage>
      <ConnectAgentCard
        appHref={buildLocalePath(locale, importHref ?? "/dashboard")}
        email={sessionUser?.email}
        guideUrl={agentStartUrl(baseUrl)}
        mcpUrl={`${baseUrl}${MCP_ENDPOINT_PATH}`}
        workspaceCount={workspaces.length}
      />
    </CenteredCardPage>
  );
}
