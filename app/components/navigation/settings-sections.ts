import type { LucideIcon } from "lucide-react";

import {
  Bot,
  Building2,
  Cable,
  CreditCard,
  Download,
  History,
  Send,
  Shield,
  SlidersHorizontal,
  UserCircle,
  Users,
  Webhook,
} from "lucide-react";

import { Resource } from "@/generated/prisma";

import type { SettingsSlug } from "@/core/navigation/settings-routes";
import type { AppMode } from "@/core/config/environment";

export type SettingsSection = "account" | "workspace";

type SettingsSubroute = {
  slug: SettingsSlug;
  labelKey: string;
  icon: LucideIcon;
  resource?: Resource;
  anyResource?: readonly { resource: Resource; cloudOnly?: boolean }[];
  cloudOnly?: boolean;
};

export const SETTINGS_SECTIONS: Record<SettingsSection, SettingsSubroute[]> = {
  account: [
    { slug: "profile", icon: UserCircle, labelKey: "SettingsNav.profile" },
    { slug: "workspaces", icon: Building2, labelKey: "SettingsNav.workspaces" },
    {
      slug: "connections",
      icon: Cable,
      labelKey: "SettingsNav.connections",
      anyResource: [{ resource: Resource.inboxMessages, cloudOnly: true }, { resource: Resource.api }],
    },
  ],
  workspace: [
    { slug: "general", icon: SlidersHorizontal, labelKey: "SettingsNav.general" },
    { slug: "members", icon: Users, labelKey: "SettingsNav.members", resource: Resource.users },
    { slug: "roles", icon: Shield, labelKey: "SettingsNav.roles", resource: Resource.users },
    { slug: "billing", icon: CreditCard, labelKey: "SettingsNav.billing", resource: Resource.company, cloudOnly: true },
    { slug: "activity", icon: History, labelKey: "SettingsNav.activity", resource: Resource.activityLog },
    { slug: "agents", icon: Bot, labelKey: "SettingsNav.agents", resource: Resource.company },
    { slug: "webhooks", icon: Webhook, labelKey: "SettingsNav.webhooks", resource: Resource.api },
    { slug: "incoming-webhooks", icon: Download, labelKey: "SettingsNav.incomingWebhooks", resource: Resource.api },
    { slug: "webhook-deliveries", icon: Send, labelKey: "SettingsNav.deliveries", resource: Resource.api },
  ],
};

export function settingsSectionOf(slug: string): SettingsSection | null {
  return (
    (Object.keys(SETTINGS_SECTIONS) as SettingsSection[]).find((section) =>
      SETTINGS_SECTIONS[section].some((subroute) => subroute.slug === slug),
    ) ?? null
  );
}

export function visibleSubroutes(
  section: SettingsSection,
  appMode: AppMode,
  canAccess: (resource: Resource) => boolean,
): SettingsSubroute[] {
  return SETTINGS_SECTIONS[section].filter(
    (subroute) =>
      (appMode !== "self-hosted" || !subroute.cloudOnly) &&
      (!subroute.resource || canAccess(subroute.resource)) &&
      (!subroute.anyResource ||
        subroute.anyResource.some(
          (entry) => (appMode !== "self-hosted" || !entry.cloudOnly) && canAccess(entry.resource),
        )),
  );
}
