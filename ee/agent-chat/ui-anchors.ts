import { Resource } from "@/generated/prisma";

import { SETTINGS_SECTIONS, type SettingsSection } from "@/core/navigation/settings-sections";
import { type SettingsSlug, settingsHref, WEBHOOK_DELIVERIES_HREF } from "@/core/navigation/settings-routes";

export type AnchorPage = {
  scope: string;
  route: string;
  label: string;
  opener?: string;
};

export type FormAnchorPage = AnchorPage & {
  discard: "cancel" | "unsavedChangesBar";
};

export type AnchorControl = {
  control: string;
  description: string;
  prerequisite?: string;
};

export type ControlPage = {
  scope: string;
  route: string;
  controls: AnchorControl[];
};

export const TOOLBAR_PAGES_WITH_ADD: AnchorPage[] = [
  { scope: "automations", route: "/automations", label: "automations" },
  {
    scope: "settings-members",
    route: settingsHref("members"),
    label: "team members",
  },
  { scope: "settings-webhooks", route: settingsHref("webhooks"), label: "webhooks" },
  { scope: "settings-roles", route: settingsHref("roles"), label: "roles" },
];

export const TOOLBAR_PAGES_WITHOUT_ADD: AnchorPage[] = [
  { scope: "trash", route: "/trash", label: "trash" },
  {
    scope: "settings-webhook-deliveries",
    route: WEBHOOK_DELIVERIES_HREF,
    label: "webhook deliveries",
  },
];

export const FORM_PAGES: FormAnchorPage[] = [
  {
    scope: "settings-profile",
    route: settingsHref("profile"),
    label: "profile settings form",
    discard: "unsavedChangesBar",
  },
  {
    scope: "settings-general",
    route: settingsHref("general"),
    label: "workspace name form (roles with company Manage)",
    discard: "unsavedChangesBar",
  },
  {
    scope: "member-modal",
    route: settingsHref("members"),
    label: "member dialog (roles with Manage only)",
    opener: "a member row",
    discard: "cancel",
  },
  {
    scope: "webhook-modal",
    route: settingsHref("webhooks"),
    label: "webhook dialog (roles with API Manage only; open it first)",
    opener: "settings-webhooks-add",
    discard: "cancel",
  },
  {
    scope: "role-modal",
    route: "/settings/roles",
    label: "role dialog (roles with Manage only; not shown for the system role and your own role; open it first)",
    opener: "settings-roles-add",
    discard: "cancel",
  },
  {
    scope: "widget-modal",
    route: "/dashboard",
    label: "dashboard widget dialog (a new widget shows its save bar after you pick its type)",
    opener: "widget-modal-kind",
    discard: "cancel",
  },
  {
    scope: "routine-modal",
    route: "/automations",
    label:
      "dialog of a scheduled automation that Mate carries out (open it first: New automation, Start blank, then On a schedule at the top of the first step)",
    opener: "automations-add",
    discard: "cancel",
  },
];

export const CONTROL_PAGES: ControlPage[] = [
  {
    scope: "widget-modal",
    route: "/dashboard",
    controls: [
      {
        control: "kind",
        description:
          "Widget type cards (a number, a ranked table and the charts, a calendar as upcoming days or as a month, a map and the activity timeline) on step 1 of the add-widget dialog; picking one continues to the widget settings and their Save button",
        prerequisite: "dashboard-add-widget",
      },
    ],
  },
  {
    scope: "settings-billing",
    route: settingsHref("billing"),
    controls: [
      {
        control: "manage",
        description:
          "Manage with Lemon Squeezy button: opens the Lemon Squeezy portal of the customer who pays for this workspace, already signed in, for payment method, invoices and cancelling; it works for every admin, whichever email address paid (roles with company Manage once the workspace has a Lemon Squeezy subscription; not on Enterprise). To change the plan, point to the plan-change cards instead, which show the steps before opening the same page",
      },
      {
        control: "refresh",
        description:
          "Refresh button that reloads the subscription status from billing (roles with company Manage once the workspace has a Lemon Squeezy subscription; not during the trial or on Enterprise)",
      },
      {
        control: "plan-picker",
        description:
          "Plan cards (Starter, Pro, Business, Max) that start a paid subscription (roles with company Manage, while the workspace has no Lemon Squeezy subscription yet, even if the status chip says Active; not on Enterprise)",
      },
      {
        control: "plan-change",
        description:
          "Plan cards of a paying workspace, the place to upgrade or downgrade: the current plan is marked Current plan and the other cards have Upgrade to … / Downgrade to … buttons. A button shows the steps and, with Open Lemon Squeezy, opens Lemon Squeezy's billing page, already signed in; there the admin opens the three-dot menu next to the subscription (the one whose plan and renewal date match Billing if several are listed), chooses Update, selects the plan under Variant and clicks Save, leaving Quantity as it is. It works for every admin, whichever email address paid, and needs no Lemon Squeezy login. Lemon Squeezy applies the change at once, charges the difference for the rest of the billing period for a higher plan or credits it for a lower one, and the new plan shows on Billing after Lemon Squeezy reports it. Downgrade cards say which connected accounts the lower plan disconnects and, below Business, that shared accounts become private (roles with company Manage while the subscription is Active; not on Enterprise)",
      },
    ],
  },
  {
    scope: "settings-profile",
    route: settingsHref("profile"),
    controls: [
      {
        control: "verify-email",
        description:
          "Top bar button that emails a 6-digit confirmation code and opens the field to enter it (only while your email is unverified)",
      },
      { control: "first-name", description: "Your first name input" },
      { control: "last-name", description: "Your last name input" },
      {
        control: "avatar-url",
        description: "Avatar URL input for your profile picture",
      },
      {
        control: "display-language",
        description: "Display language select for the app interface",
      },
      {
        control: "formatting-locale",
        description: "Formatting locale select for dates, numbers and currency",
      },
      {
        control: "theme",
        description: "Theme select for light, dark or system appearance",
      },
    ],
  },
  {
    scope: "settings-workspaces",
    route: settingsHref("workspaces"),
    controls: [
      {
        control: "create",
        description: "New workspace row at the end of the list, which opens the dialog of that name (not in the demo)",
      },
      {
        control: "leave",
        description:
          "Leave button on the current workspace's row, which asks for confirmation; disabled with the reason for the only active admin (active members, not in the demo)",
      },
    ],
  },
  {
    scope: "settings-general",
    route: settingsHref("general"),
    controls: [
      {
        control: "name",
        description: "Workspace name input; editable for roles with company Manage, read-only otherwise",
      },
      {
        control: "leave",
        description:
          "Leave workspace button in the last panel, which asks for confirmation; disabled with the reason for the only active admin (not in the demo)",
      },
    ],
  },
  {
    scope: "member-modal",
    route: settingsHref("members"),
    controls: [
      {
        control: "email",
        description: "Read-only email of the member in the member dialog",
        prerequisite: "a member row",
      },
      {
        control: "first-name",
        description: "First name input in the member dialog; editable for roles with Manage, read-only on your own row",
        prerequisite: "a member row",
      },
      {
        control: "last-name",
        description: "Last name input in the member dialog; editable for roles with Manage, read-only on your own row",
        prerequisite: "a member row",
      },
      {
        control: "role",
        description:
          "Role select that sets the member's permissions; editable for roles with Manage, read-only on your own row",
        prerequisite: "a member row",
      },
      {
        control: "avatar-url",
        description: "Avatar URL input in the member dialog; editable for roles with Manage, read-only on your own row",
        prerequisite: "a member row",
      },
      {
        control: "status",
        description:
          "Status select that activates or deactivates the member; editable for roles with Manage, read-only on your own row",
        prerequisite: "a member row",
      },
      {
        control: "remove",
        description:
          "Remove from workspace action in the member dialog header; for roles with Manage, absent on your own row and for members who left",
        prerequisite: "a member row",
      },
    ],
  },
  {
    scope: "invite-modal",
    route: settingsHref("members"),
    controls: [
      {
        control: "tab-link",
        description: "Share link tab of the invite dialog, shown when the dialog opens",
        prerequisite: "settings-members-add",
      },
      {
        control: "link",
        description: "Read-only invitation link on the Share link tab of the invite dialog",
        prerequisite: "settings-members-add",
      },
      {
        control: "copy-link",
        description: "Button that copies the invitation link on the Share link tab of the invite dialog",
        prerequisite: "settings-members-add",
      },
      {
        control: "tab-email",
        description: "Send emails tab of the invite dialog for inviting members by email",
        prerequisite: "settings-members-add",
      },
      {
        control: "emails",
        description: "Email addresses input of the invite dialog (open its Send emails tab first)",
        prerequisite: "invite-modal-tab-email",
      },
      {
        control: "send",
        description: "Send invitations button of the invite dialog (open its Send emails tab first)",
        prerequisite: "invite-modal-tab-email",
      },
    ],
  },
  {
    scope: "webhook-modal",
    route: settingsHref("webhooks"),
    controls: [
      {
        control: "url",
        description: "Endpoint URL input of the webhook dialog",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "description",
        description: "Description input of the webhook dialog",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "events",
        description: "Events select that picks which record events the webhook sends",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "secret",
        description: "Signing secret input of the webhook dialog",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "headers",
        description: "Custom request headers input of the webhook dialog",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "body-template",
        description: "Custom request body template input of the webhook dialog",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "enabled",
        description: "Enabled checkbox that pauses or resumes the webhook",
        prerequisite: "settings-webhooks-add",
      },
      {
        control: "delete",
        description: "Delete button of a saved webhook for roles with Manage",
        prerequisite: "a webhook row",
      },
    ],
  },
  {
    scope: "role-modal",
    route: settingsHref("roles"),
    controls: [
      {
        control: "delete",
        description:
          "Delete button of a saved custom role that no member uses, for roles with Manage; not for the system role",
        prerequisite: "a role row",
      },
    ],
  },
  {
    scope: "webhook-delivery-modal",
    route: WEBHOOK_DELIVERIES_HREF,
    controls: [
      {
        control: "resend",
        description:
          "Resend button in the Event details dialog of a webhook delivery for roles with Manage, only on Delivered or Failed deliveries (not Pending or Sending)",
        prerequisite: "a delivery row",
      },
    ],
  },
  {
    scope: "settings-api-keys",
    route: settingsHref("connections"),
    controls: [
      {
        control: "generate",
        description:
          "New API key button in the API keys section of Connections, which opens the dialog of that name (roles with API Manage)",
      },
    ],
  },
  {
    scope: "api-key",
    route: settingsHref("connections"),
    controls: [
      {
        control: "option-standard",
        description: "Standard API key option on the first step of the API key dialog",
        prerequisite: "settings-api-keys-generate",
      },
      {
        control: "name",
        description: "Name input of a standard API key (choose the standard option first)",
        prerequisite: "api-key-option-standard",
      },
      {
        control: "expires",
        description: "Expiry date picker of a standard API key; empty means it never expires",
        prerequisite: "api-key-option-standard",
      },
      {
        control: "save",
        description: "Save button that creates the standard API key; enabled once something changed",
        prerequisite: "api-key-option-standard",
      },
      {
        control: "delete",
        description: "Delete button of a saved API key",
        prerequisite: "an API key row",
      },
    ],
  },
  {
    scope: "connected-account",
    route: settingsHref("connections"),
    controls: [
      {
        control: "tab-details",
        description: "Details tab with provider, status, visibility and owner",
        prerequisite: "an account row",
      },
      {
        control: "tab-email",
        description: "Email tab for appearance and signature of an email account you connected",
        prerequisite: "an account row",
      },
      {
        control: "tab-folders",
        description: "Folders tab that picks the synced folders shown in the inbox, for accounts with folders",
        prerequisite: "an account row",
      },
      {
        control: "visibility",
        description:
          "Switch that shares an account you connected with the team; shared accounts need the Business plan in the cloud",
        prerequisite: "an account row",
      },
      {
        control: "signature",
        description: "Switch that adds a signature to emails sent from an email account you connected",
        prerequisite: "connected-account-tab-email",
      },
      {
        control: "email-save",
        description: "Save button of the Email tab; enabled once something changed",
        prerequisite: "connected-account-tab-email",
      },
      {
        control: "resync",
        description:
          "Resync button in the connected account dialog for a running or connecting account you connected; needs Manage on Inbox messages",
        prerequisite: "an account row",
      },
      {
        control: "reactivate",
        description:
          "Reactivate button that reconnects a stopped or failed account you connected; needs Manage on Inbox messages",
        prerequisite: "an account row",
      },
      {
        control: "disconnect",
        description: "Disconnect button that removes an account you connected; needs Manage on Inbox messages",
        prerequisite: "an account row",
      },
    ],
  },
];

type PrimaryNavPage = {
  key: string;
  route: string;
  description: string;
  labelKeys: string[];
  resource?: Resource;
  cloudOnly?: boolean;
};

export const PRIMARY_NAV_PAGES: PrimaryNavPage[] = [
  {
    key: "dashboard",
    route: "/dashboard",
    description: "Sidebar link to the dashboard with pipeline widgets",
    labelKeys: ["NavigationBar.dashboard"],
  },
  {
    key: "calendar",
    route: "/calendar",
    description: "Sidebar link to the combined calendar with record dates and connected events",
    labelKeys: ["Planner.title"],
  },
  {
    key: "wiki",
    route: "/wiki",
    description: "Sidebar link to the Knowledge Base, the workspace's own pages that Mate reads as reference",
    labelKeys: ["NavigationBar.wiki"],
    resource: Resource.wiki,
  },
  {
    key: "inbox",
    route: "/inbox",
    description: "Sidebar link to the unified messaging inbox",
    labelKeys: ["NavigationBar.inbox"],
    resource: Resource.inboxMessages,
    cloudOnly: true,
  },
  {
    key: "configure-records",
    route: "/configure",
    description:
      "Sidebar link to Data model, where schema managers edit lists, fields, calculations, relationships and the map of lists",
    labelKeys: ["RecordModel.configure"],
  },
  {
    key: "automations",
    route: "/automations",
    description:
      "Sidebar link to Automations, one list of everything that runs on its own: automations started by an event and scheduled ones",
    labelKeys: ["NavigationBar.automations"],
    resource: Resource.routines,
  },
  {
    key: "trash",
    route: "/trash",
    description: "Sidebar link to Trash, where deleted items wait 30 days and can be restored or deleted permanently",
    labelKeys: ["NavigationBar.trash"],
  },
];

export const MENU_NAV_TARGETS: {
  key: string;
  description: string;
  labelKey: string;
}[] = [
  {
    key: "workspace-menu",
    description:
      "Workspace menu on the workspace name at the top of the sidebar: the person's workspaces to switch between, New workspace, Invite members, Members, Settings, Billing and, for operators, the Operator console",
    labelKey: "WorkspaceMenu.label",
  },
  {
    key: "personal-menu",
    description:
      "Personal menu on the avatar at the bottom of the sidebar: Profile & preferences, Theme, Language, Keyboard shortcuts, Documentation, Send feedback, Customize sidebar and Sign out",
    labelKey: "UserAvatar.menu",
  },
];

export const SETTINGS_NAV_DESCRIPTIONS: Record<SettingsSlug, string> = {
  profile: "Settings link to Profile & preferences: name, avatar, language, theme and email verification",
  workspaces:
    "Settings link to Workspaces, every workspace the person belongs to with role, status and plan, and Switch, Leave and New workspace",
  connections:
    "Settings link to Connections: the connected accounts for email, calendars, LinkedIn, WhatsApp, Instagram and Telegram, the AI apps signed in to Customermates, and API keys",
  general: "Settings link to General, the workspace name and Leave workspace",
  members: "Settings link to Members, the team members of the workspace and their roles",
  roles: "Settings link to Roles and their permissions",
  billing: "Settings link to Billing, the plan, subscription, trial status and invoices",
  activity: "Settings link to Audit log, the log of changes in the workspace",
  agents:
    "Settings link to Agents, the workspace's own AI provider keys, the runners that work for it and their recent runs",
  webhooks: "Settings link to Webhooks; each webhook row offers Show deliveries for its sent deliveries",
  "incoming-webhooks":
    "Settings link to Incoming webhooks, the addresses other systems post to so a record is created in a list",
  "webhook-deliveries": "Settings link to Webhook log, the sent webhook deliveries, directly below Incoming webhooks",
};

function settingsNavKeys(section: SettingsSection): string[] {
  return SETTINGS_SECTIONS[section].map((subroute) => `settings-${subroute.slug}`);
}

export const SCOPES_WITHOUT_FILTER = new Set(["settings-roles"]);

export const TOOLBAR_SCOPES_WITH_ADD = TOOLBAR_PAGES_WITH_ADD.map((page) => page.scope);
export const TOOLBAR_SCOPES_WITHOUT_ADD = TOOLBAR_PAGES_WITHOUT_ADD.map((page) => page.scope);
export const FORM_SCOPES = FORM_PAGES.map((page) => page.scope);

export const NAV_KEYS = [
  ...PRIMARY_NAV_PAGES.map((page) => page.key),
  ...MENU_NAV_TARGETS.map((menu) => menu.key),
  ...(Object.keys(SETTINGS_SECTIONS) as SettingsSection[]).flatMap(settingsNavKeys),
];
