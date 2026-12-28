"use client";

import { Fragment, useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { ArrowLeft } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { cn } from "@/core/utils/cn";
import { useRootStore } from "@/core/stores/root-store.provider";
import { IntlLink } from "@/i18n/navigation";

import { ShellHeader } from "./shell-header";
import { stripLocalePrefix } from "@/i18n/locale-paths";
import { stripWorkspacePrefix } from "@/core/navigation/workspace-paths";
import { useTopBarActions } from "./topbar-actions-context";
import { buildAppTopbarCrumbs } from "./app-topbar-crumbs";

export const AppTopBar = observer(({ operatorConsoleVisible }: { operatorConsoleVisible: boolean }) => {
  const t = useTranslations();
  const pathname = stripWorkspacePrefix(usePathname());
  const searchParams = useSearchParams();
  const inboxThreadId = searchParams.get("threadId");
  const rootStore = useRootStore();
  const navigationDisabled = !rootStore.recordWorkspaceStore.routeReady(stripLocalePrefix(pathname));
  const { layoutStore } = rootStore;
  const { actions, override } = useTopBarActions();

  const { crumbs } = useMemo(
    () => buildAppTopbarCrumbs(pathname, t, layoutStore.runtimeIdentity, inboxThreadId, operatorConsoleVisible),
    [pathname, t, layoutStore.runtimeIdentity, inboxThreadId, operatorConsoleVisible],
  );

  if (crumbs.length === 0) return <ShellHeader actions={override ?? actions} navigationDisabled={navigationDisabled} />;

  return (
    <ShellHeader actions={override ?? actions} navigationDisabled={navigationDisabled}>
      <Breadcrumb aria-label={t("Common.ariaLabels.breadcrumb")} className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap gap-1 sm:gap-2">
          {crumbs.map((c, i) => {
            const isLeaf = i === crumbs.length - 1;
            const page = (
              <BreadcrumbPage
                aria-busy={c.isLoading || undefined}
                className="flex min-w-0 items-center gap-1.5 truncate"
                data-entity-crumb-loading={c.isLoading || undefined}
              >
                {c.isLoading ? (
                  <>
                    {c.showAvatarPlaceholder && <Skeleton aria-hidden="true" className="size-4 shrink-0 rounded-sm" />}

                    <Skeleton aria-hidden="true" className="h-4 w-24 max-w-[30vw] rounded-sm" />

                    <span className="sr-only">{c.label}</span>
                  </>
                ) : (
                  <>
                    {isLeaf && c.isEntity && (
                      <Avatar aria-hidden="true" name={c.label} size="sm" src={c.pictureUrl ?? null} />
                    )}

                    <span className="truncate">{c.label}</span>
                  </>
                )}
              </BreadcrumbPage>
            );
            return (
              <Fragment key={i}>
                {i > 0 && <BreadcrumbSeparator className="shrink-0 max-sm:hidden" />}

                <BreadcrumbItem
                  className={cn(
                    isLeaf ? "min-w-0 shrink" : "max-w-max min-w-0 shrink-0 grow basis-6",
                    c.leadsToOpenPage && "max-sm:hidden",
                  )}
                >
                  {c.href && !isLeaf ? (
                    <BreadcrumbLink asChild className="min-w-0 max-sm:px-1">
                      <IntlLink href={c.href}>
                        <ArrowLeft aria-hidden className="size-4 sm:hidden" />

                        <span className="block truncate max-sm:sr-only">{c.label}</span>
                      </IntlLink>
                    </BreadcrumbLink>
                  ) : isLeaf && !c.isLoading && !layoutStore.headedByPage ? (
                    <h1 className="min-w-0">{page}</h1>
                  ) : (
                    page
                  )}
                </BreadcrumbItem>
              </Fragment>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>
    </ShellHeader>
  );
});
