"use client";

import type { SVGProps } from "react";

import { ChevronRight } from "lucide-react";

import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Icon } from "@/components/shared/icon";
import { AppLink } from "@/components/shared/app-link";
import { ItemActions } from "@/components/ui/item-actions";

import { NavLinkPendingIndicator } from "./nav-link-pending-indicator";

export type NavItem = {
  key: string;
  title: string;
  href: string;
  icon: React.FC<SVGProps<SVGSVGElement>>;
  visible: boolean;
  badge?: number;
  planTag?: { plan: string; label: string };
  items?: NavItem[];
};

export type NavGroup = {
  key: string;
  label: string;
  items: NavItem[];
  topLevel?: boolean;
};

type NavMainParentProps = {
  item: NavItem;
  pathname: string | null;
  onNavigate: (next: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemProps?: React.ComponentProps<"li">;
  action?: React.ReactNode;
  actionsLabel?: string;
  menu?: React.ReactNode;
};

export const NAV_ITEM_ACTION_PADDING =
  "fine-hover:group-focus-within/item-actions:pr-8 fine-hover:group-hover/item-actions:pr-8";

export function NavBadge({ count }: { count: number }) {
  if (count <= 0) return null;

  return (
    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-warning/25 px-1.5 text-[11px] font-medium text-warning-soft-foreground tabular-nums group-data-[collapsible=icon]:hidden">
      {count}
    </span>
  );
}

export function NavPlanTag({ tag }: { tag?: NavItem["planTag"] }) {
  if (!tag) return null;

  return (
    <span
      aria-label={tag.label}
      className="ml-auto inline-flex h-5 shrink-0 items-center rounded-md border border-border px-1.5 text-[11px] font-medium text-muted-foreground group-data-[collapsible=icon]:hidden"
      data-nav-plan-tag={tag.plan}
      role="note"
    >
      {tag.plan}
    </span>
  );
}

export function NavMainParent({
  item,
  pathname,
  onNavigate,
  open,
  onOpenChange,
  itemProps,
  action,
  actionsLabel,
  menu,
}: NavMainParentProps) {
  const subBadgeCount = (item.items ?? []).reduce((sum, sub) => sum + (sub.badge ?? 0), 0);

  return (
    <Collapsible asChild className="group/collapsible" open={open} onOpenChange={onOpenChange}>
      <ItemActions label={actionsLabel} menu={menu}>
        <SidebarMenuItem {...itemProps}>
          <SidebarMenuButton
            className={action ? NAV_ITEM_ACTION_PADDING : undefined}
            id={`nav-${item.key}`}
            tooltip={item.title}
            onClick={() => onOpenChange(!open)}
          >
            <Icon icon={item.icon} />

            <span className="min-w-0 truncate" data-sidebar-item-label="">
              {item.title}
            </span>

            {!open && <NavBadge count={subBadgeCount} />}

            <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
          </SidebarMenuButton>

          {action}

          <CollapsibleContent
            className="overflow-hidden data-[state=open]:animate-collapsible-down data-[state=closed]:animate-collapsible-up"
            onContextMenu={menu ? (event) => event.stopPropagation() : undefined}
            onMouseDown={itemProps ? (event) => event.stopPropagation() : undefined}
            onPointerDown={menu ? (event) => event.stopPropagation() : undefined}
          >
            <SidebarMenuSub>
              {(item.items ?? []).map((sub) => {
                const subActive = pathname ? pathname === sub.href || pathname.startsWith(sub.href + "/") : false;
                return (
                  <SidebarMenuSubItem key={sub.key}>
                    {subActive && (
                      <span
                        aria-hidden
                        className="absolute -left-[11px] top-1 bottom-1 w-0.5 rounded-full bg-primary"
                      />
                    )}

                    <SidebarMenuSubButton asChild isActive={subActive}>
                      <AppLink
                        prefetchOnIntent
                        appearance="unstyled"
                        href={sub.href}
                        id={`nav-${sub.key}`}
                        onClick={() => onNavigate(sub.key)}
                      >
                        <span className="min-w-0 truncate">{sub.title}</span>

                        <NavBadge count={sub.badge ?? 0} />

                        <NavLinkPendingIndicator />
                      </AppLink>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                );
              })}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      </ItemActions>
    </Collapsible>
  );
}
