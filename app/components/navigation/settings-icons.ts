import type { LucideIcon } from "lucide-react";
import type { SettingsSlug } from "@/core/navigation/settings-routes";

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

export const SETTINGS_ICONS: Record<SettingsSlug, LucideIcon> = {
  profile: UserCircle,
  workspaces: Building2,
  connections: Cable,
  general: SlidersHorizontal,
  members: Users,
  roles: Shield,
  billing: CreditCard,
  activity: History,
  agents: Bot,
  webhooks: Webhook,
  "incoming-webhooks": Download,
  "webhook-deliveries": Send,
};
