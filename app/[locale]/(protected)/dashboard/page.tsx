import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";

import { demoDefaultWorkspaceSlug } from "@/core/solutions/solution-catalog";
import { pageSearch, type PageSearchParams } from "@/core/navigation/page-search";
import {
  WORKSPACE_ENTRY_TARGET_PARAM,
  workspaceEntryTarget,
  workspaceLocalePath,
} from "@/core/navigation/workspace-paths";
import { env } from "@/env";
import { buildLocalePath } from "@/i18n/locale-paths";
import { requireAccess } from "@/features/auth/next/require";
import { resolveRequestAccountState } from "@/features/auth/next/resolve-account-state";

const OPERATOR_PATH = /^\/operator(?:[/?#]|$)/u;

type Props = {
  searchParams: Promise<PageSearchParams>;
};

export default async function WorkspaceEntryPage({ searchParams }: Props) {
  const { [WORKSPACE_ENTRY_TARGET_PARAM]: target, ...rest } = await searchParams;
  const path = workspaceEntryTarget(target);
  if (!OPERATOR_PATH.test(path)) await requireAccess();

  const { user } = await resolveRequestAccountState();
  const locale = await getLocale();
  const slug = env.APP_MODE === "demo" ? demoDefaultWorkspaceSlug(locale) : user?.company?.slug;
  if (!slug) redirect(buildLocalePath(locale, "/onboarding"));

  redirect(`${workspaceLocalePath(locale, slug, path)}${pageSearch(rest)}`);
}
