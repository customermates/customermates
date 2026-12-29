"use client";

import type { ReactNode, SVGProps } from "react";

import { useRef } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { ArrowLeft, Search } from "lucide-react";

import { DOC_NAV_GROUPS } from "@/features/docs/docs-nav";
import { ThemedImage } from "@/components/shared/themed-image";
import { Icon } from "@/components/shared/icon";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { focusOverlayContent } from "@/components/ui/overlay-focus-target";
import { IntlLink } from "@/i18n/navigation";
import { stripLocalePrefix } from "@/i18n/locale-paths";

import { DocsSearchField, DocsSearchHits } from "./docs-search";
import { useDocsSearch } from "./use-docs-search";

export type DocSidebarItem = {
  key: string;
  url: string;
  title: string;
  icon: React.FC<SVGProps<SVGSVGElement>>;
};

export type DocSidebarGroup = {
  key: string;
  label: string;
  items: DocSidebarItem[];
};

export function normalizeDocsPath(path: string): string {
  let normalized = path;
  if (normalized.length > 1 && normalized.endsWith("/")) normalized = normalized.slice(0, -1);

  return stripLocalePrefix(normalized);
}

export function isDocItemActive(item: DocSidebarItem, normalizedPathname: string): boolean {
  const itemUrl = normalizeDocsPath(item.url);

  if (itemUrl === "/docs/openapi")
    return normalizedPathname === itemUrl || normalizedPathname.startsWith("/docs/openapi/");

  return normalizedPathname === itemUrl;
}

export function useDocGroups(): DocSidebarGroup[] {
  const t = useTranslations();
  return DOC_NAV_GROUPS.map((group) => ({
    key: group.key,
    label: t(group.i18nKey),
    items: group.items.map((item) => ({
      key: item.slug || "introduction",
      url: item.slug ? `/docs/${item.slug}` : "/docs",
      title: t(item.i18nKey),
      icon: item.icon,
    })),
  }));
}

function focusDrawer(event: Event) {
  event.preventDefault();
  focusOverlayContent(event);
}

function DocItemRow({
  item,
  isActive,
  onNavigate,
}: {
  item: DocSidebarItem;
  isActive: boolean;
  onNavigate: () => void;
}): ReactNode {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
        <IntlLink href={item.url} onClick={onNavigate}>
          <Icon icon={item.icon} />

          <span className="truncate">{item.title}</span>
        </IntlLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export const DocsSidebar = observer(() => {
  const t = useTranslations();
  const pathname = usePathname();
  const groups = useDocGroups();
  const { isMobile, setOpen, setOpenMobile, state } = useSidebar();
  const docs = useDocsSearch("guide");
  const fieldRef = useRef<HTMLInputElement>(null);
  const normalizedPathname = normalizeDocsPath(pathname);

  const logoAlt = t("Common.imageAlt.logo");
  const isFolded = state === "collapsed" && !isMobile;
  const closeMobileSidebar = () => setOpenMobile(false);
  const closeSearch = () => {
    closeMobileSidebar();
    if (isMobile) docs.search("");
  };
  const unfoldAndSearch = () => {
    flushSync(() => setOpen(true));
    fieldRef.current?.focus();
  };

  return (
    <Sidebar className="print:hidden" collapsible="icon" variant="inset" onOpenAutoFocus={focusDrawer}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg">
              <IntlLink href="/" onClick={closeMobileSidebar}>
                <ThemedImage
                  alt={logoAlt}
                  className="size-8 shrink-0 rounded-lg"
                  height={32}
                  loading="eager"
                  src="customermates-square.svg"
                  width={32}
                />

                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">Customermates</span>

                  <span className="truncate text-xs text-muted-foreground">{t("NavigationBar.docs")}</span>
                </div>
              </IntlLink>
            </SidebarMenuButton>
          </SidebarMenuItem>

          {isFolded && (
            <SidebarMenuItem>
              <SidebarMenuButton tooltip={t("DocsSidebar.searchLabel")} type="button" onClick={unfoldAndSearch}>
                <Icon icon={Search} />

                <span>{t("DocsSidebar.searchLabel")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>

        {!isFolded && (
          <DocsSearchField
            ref={fieldRef}
            className="h-9"
            docs={docs}
            label={t("DocsSidebar.searchLabel")}
            onNavigate={closeSearch}
          />
        )}
      </SidebarHeader>

      <SidebarContent>
        {!isFolded && <DocsSearchHits className="mx-2" docs={docs} onNavigate={closeSearch} />}

        {(() => {
          if (docs.hits && !isFolded) return null;

          const leafGroups = groups.filter((g) => g.items.length === 1 && g.items[0].title === g.label);
          const labeledGroups = groups.filter((g) => !(g.items.length === 1 && g.items[0].title === g.label));

          return (
            <>
              {leafGroups.length > 0 && (
                <SidebarGroup>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {leafGroups.map((group) => (
                        <DocItemRow
                          key={group.key}
                          isActive={isDocItemActive(group.items[0], normalizedPathname)}
                          item={group.items[0]}
                          onNavigate={closeMobileSidebar}
                        />
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              )}

              {labeledGroups.map((group) => (
                <SidebarGroup key={group.key}>
                  <SidebarGroupLabel>{group.label}</SidebarGroupLabel>

                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map((item) => (
                        <DocItemRow
                          key={item.key}
                          isActive={isDocItemActive(item, normalizedPathname)}
                          item={item}
                          onNavigate={closeMobileSidebar}
                        />
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
            </>
          );
        })()}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={t("DocsSidebar.goBack")}>
              <IntlLink href="/" onClick={closeMobileSidebar}>
                <Icon icon={ArrowLeft} />

                <span>{t("DocsSidebar.goBack")}</span>
              </IntlLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
});
