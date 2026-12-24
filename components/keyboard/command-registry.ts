import type { AppMode } from "@/core/config/environment";

import { Action, Resource } from "@/generated/prisma";
import { SETTINGS_SECTIONS } from "@/app/components/navigation/settings-sections";
import { type SettingsSlug, settingsHref } from "@/core/navigation/settings-routes";

import { CONNECT_INTENT_AI_CLIENTS, CONNECT_INTENT_CHANNELS, connectIntentHref } from "./connect-intent";

type CommandKind = "page" | "setting" | "action";

export type CommandActionId =
  | "add"
  | "shortcuts"
  | "switchView"
  | "themeLight"
  | "themeDark"
  | "themeSystem"
  | "inviteMembers"
  | "createWorkspace"
  | "sendFeedback"
  | "signOut";

export type CommandLevelId = "workspaces";

type CommandTarget = { href: string } | { control: string } | { action: CommandActionId } | { level: CommandLevelId };

type CommandRequirement = {
  resource?: Resource;
  anyResource?: readonly { resource: Resource; cloudOnly?: boolean }[];
  action?: Action;
  cloudOnly?: boolean;
  schemaManager?: boolean;
  listPage?: boolean;
  otherWorkspaces?: boolean;
  workspaceCreation?: boolean;
};

type Command<Id extends string> = {
  id: Id;
  labelKey: string;
  kind: CommandKind;
  target: CommandTarget;
  parentId?: string;
  requires?: CommandRequirement;
};

type CommandIdOf<Commands extends Record<string, { id: string }>> = Commands[keyof Commands]["id"];

export type CommandEnvironment = {
  appMode: AppMode;
  canManageSchema: boolean;
  onListPage: boolean;
  otherWorkspaces: boolean;
  can: (resource: Resource, action: Action) => boolean;
};

function withKnownIds<Id extends string>(commands: readonly Command<Id>[]): readonly Command<Id>[] {
  return commands;
}

function profileSetting<Name extends string>(name: Name, control: string): Command<`setting.profile.${Name}`> {
  return {
    id: `setting.profile.${name}`,
    labelKey: `Common.inputs.${name}`,
    kind: "setting",
    parentId: "settings.profile",
    target: { control: `settings-profile-${control}` },
  };
}

const CHANNEL_CONNECTION_COMMANDS = {
  google: { id: "setting.channels.google", labelKey: "CommandPalette.labels.connect.google" },
  outlook: { id: "setting.channels.outlook", labelKey: "CommandPalette.labels.connect.outlook" },
  imap: { id: "setting.channels.imap", labelKey: "CommandPalette.labels.connect.imap" },
  whatsapp: { id: "setting.channels.whatsapp", labelKey: "CommandPalette.labels.connect.whatsapp" },
  linkedin: { id: "setting.channels.linkedin", labelKey: "CommandPalette.labels.connect.linkedin" },
  linkedin_sales_navigator: {
    id: "setting.channels.linkedinSalesNavigator",
    labelKey: "CommandPalette.labels.connect.linkedinSalesNavigator",
  },
  linkedin_recruiter: {
    id: "setting.channels.linkedinRecruiter",
    labelKey: "CommandPalette.labels.connect.linkedinRecruiter",
  },
  instagram: { id: "setting.channels.instagram", labelKey: "CommandPalette.labels.connect.instagram" },
  telegram: { id: "setting.channels.telegram", labelKey: "CommandPalette.labels.connect.telegram" },
  facebook: { id: "setting.channels.facebook", labelKey: "CommandPalette.labels.connect.facebook" },
} as const satisfies Record<(typeof CONNECT_INTENT_CHANNELS)[number], { id: string; labelKey: string }>;

const AI_CLIENT_CONNECTION_COMMANDS = {
  claude: { id: "setting.apiKeys.claude", labelKey: "CommandPalette.labels.connect.claude" },
  openai: { id: "setting.apiKeys.openai", labelKey: "CommandPalette.labels.connect.openai" },
  cursor: { id: "setting.apiKeys.cursor", labelKey: "CommandPalette.labels.connect.cursor" },
  gemini: { id: "setting.apiKeys.gemini", labelKey: "CommandPalette.labels.connect.gemini" },
} as const satisfies Record<(typeof CONNECT_INTENT_AI_CLIENTS)[number], { id: string; labelKey: string }>;

const CHANNEL_CONNECTIONS: Command<CommandIdOf<typeof CHANNEL_CONNECTION_COMMANDS>>[] = CONNECT_INTENT_CHANNELS.map(
  (channel) => ({
    ...CHANNEL_CONNECTION_COMMANDS[channel],
    kind: "setting",
    parentId: "settings.connections",
    target: { href: connectIntentHref(settingsHref("connections"), channel) },
    requires: { resource: Resource.inboxMessages, action: Action.create, cloudOnly: true },
  }),
);

const AI_CLIENT_CONNECTIONS: Command<CommandIdOf<typeof AI_CLIENT_CONNECTION_COMMANDS>>[] =
  CONNECT_INTENT_AI_CLIENTS.map((provider) => ({
    ...AI_CLIENT_CONNECTION_COMMANDS[provider],
    kind: "setting",
    parentId: "settings.connections",
    target: { href: connectIntentHref(settingsHref("connections"), provider) },
    requires: { resource: Resource.api, action: Action.create },
  }));

const SETTINGS_PAGES: Command<`settings.${SettingsSlug}`>[] = [
  ...SETTINGS_SECTIONS.account,
  ...SETTINGS_SECTIONS.workspace,
].map((subroute) => ({
  id: `settings.${subroute.slug}`,
  labelKey: subroute.labelKey,
  kind: "page",
  target: { href: settingsHref(subroute.slug) },
  requires: { resource: subroute.resource, anyResource: subroute.anyResource, cloudOnly: subroute.cloudOnly },
}));

export const STATIC_COMMANDS = withKnownIds([
  {
    id: "page.dashboard",
    labelKey: "NavigationBar.dashboard",
    kind: "page",
    target: { href: "/dashboard" },
  },
  {
    id: "page.inbox",
    labelKey: "NavigationBar.inbox",
    kind: "page",
    target: { href: "/inbox" },
    requires: { resource: Resource.inboxMessages, cloudOnly: true },
  },
  {
    id: "page.notifications",
    labelKey: "NavigationBar.notifications",
    kind: "page",
    target: { href: "/notifications" },
  },
  {
    id: "page.knowledgeBase",
    labelKey: "NavigationBar.wiki",
    kind: "page",
    target: { href: "/wiki" },
    requires: { resource: Resource.wiki },
  },
  {
    id: "page.calendar",
    labelKey: "Planner.title",
    kind: "page",
    target: { href: "/calendar" },
  },
  {
    id: "page.routines",
    labelKey: "NavigationBar.routines",
    kind: "page",
    target: { href: "/automations?kind=routine" },
    requires: { resource: Resource.routines, cloudOnly: true },
  },
  {
    id: "page.automations",
    labelKey: "NavigationBar.automations",
    kind: "page",
    target: { href: "/automations" },
    requires: { resource: Resource.routines },
  },
  {
    id: "page.trash",
    labelKey: "NavigationBar.trash",
    kind: "page",
    target: { href: "/trash" },
  },
  {
    id: "page.configure",
    labelKey: "RecordModel.configure",
    kind: "page",
    target: { href: "/configure" },
    requires: { schemaManager: true },
  },
  {
    id: "page.settings",
    labelKey: "KeyboardShortcuts.actions.goSettings",
    kind: "page",
    target: { href: settingsHref("profile") },
  },
  {
    id: "page.documentation",
    labelKey: "UserAvatar.documentation",
    kind: "page",
    target: { href: "/docs" },
  },
  ...SETTINGS_PAGES,
  profileSetting("firstName", "first-name"),
  profileSetting("lastName", "last-name"),
  profileSetting("avatarUrl", "avatar-url"),
  profileSetting("displayLanguage", "display-language"),
  profileSetting("formattingLocale", "formatting-locale"),
  profileSetting("theme", "theme"),
  {
    id: "setting.apiKeys.create",
    labelKey: "ApiKeyModal.newTitle",
    kind: "setting",
    parentId: "settings.connections",
    target: { control: "settings-api-keys-generate" },
    requires: { resource: Resource.api, action: Action.create },
  },
  {
    id: "setting.webhooks.create",
    labelKey: "WebhookModal.newTitle",
    kind: "setting",
    parentId: "settings.webhooks",
    target: { control: "settings-webhooks-add" },
    requires: { resource: Resource.api, action: Action.create },
  },
  {
    id: "setting.roles.create",
    labelKey: "RoleModal.newTitle",
    kind: "setting",
    parentId: "settings.roles",
    target: { control: "settings-roles-add" },
    requires: { resource: Resource.users, action: Action.create },
  },
  {
    id: "setting.channels.connect",
    labelKey: "CommandPalette.labels.connectChannel",
    kind: "setting",
    parentId: "settings.connections",
    target: { control: "settings-channels-connect" },
    requires: { resource: Resource.inboxMessages, cloudOnly: true },
  },
  ...CHANNEL_CONNECTIONS,
  ...AI_CLIENT_CONNECTIONS,
  {
    id: "action.add",
    labelKey: "KeyboardShortcuts.actions.add",
    kind: "action",
    target: { action: "add" },
  },
  {
    id: "action.switchView",
    labelKey: "KeyboardShortcuts.actions.switchView",
    kind: "action",
    target: { action: "switchView" },
    requires: { listPage: true },
  },
  {
    id: "action.shortcuts",
    labelKey: "KeyboardShortcuts.title",
    kind: "action",
    target: { action: "shortcuts" },
  },
  {
    id: "action.themeLight",
    labelKey: "CommandPalette.labels.themeLight",
    kind: "action",
    target: { action: "themeLight" },
  },
  {
    id: "action.themeDark",
    labelKey: "CommandPalette.labels.themeDark",
    kind: "action",
    target: { action: "themeDark" },
  },
  {
    id: "action.themeSystem",
    labelKey: "CommandPalette.labels.themeSystem",
    kind: "action",
    target: { action: "themeSystem" },
  },
  {
    id: "action.inviteMembers",
    labelKey: "WorkspaceMenu.inviteMembers",
    kind: "action",
    target: { action: "inviteMembers" },
    requires: { resource: Resource.users, action: Action.create },
  },
  {
    id: "action.switchWorkspace",
    labelKey: "CommandPalette.labels.switchWorkspace",
    kind: "action",
    target: { level: "workspaces" },
    requires: { otherWorkspaces: true },
  },
  {
    id: "action.createWorkspace",
    labelKey: "Workspaces.newTitle",
    kind: "action",
    target: { action: "createWorkspace" },
    requires: { workspaceCreation: true },
  },
  {
    id: "action.sendFeedback",
    labelKey: "UserAvatar.sendFeedback",
    kind: "action",
    target: { action: "sendFeedback" },
  },
  {
    id: "action.signOut",
    labelKey: "UserAvatar.signOut",
    kind: "action",
    target: { action: "signOut" },
  },
]);

type StaticCommand = (typeof STATIC_COMMANDS)[number];
export type StaticCommandId = StaticCommand["id"];

export function commandSynonyms(t: (key: string) => string, id: string): string[] {
  return t(`CommandPalette.synonyms.${id}`)
    .split(",")
    .map((synonym) => synonym.trim())
    .filter(Boolean);
}

export function staticCommand(id: string): StaticCommand | undefined {
  return STATIC_COMMANDS.find((entry) => entry.id === id);
}

export function commandAvailable(entry: StaticCommand, environment: CommandEnvironment): boolean {
  const requires = entry.requires;
  if (!requires) return true;
  if (requires.cloudOnly && environment.appMode === "self-hosted") return false;
  if (requires.schemaManager && !environment.canManageSchema) return false;
  if (requires.listPage && !environment.onListPage) return false;
  if (requires.otherWorkspaces && !environment.otherWorkspaces) return false;
  if (requires.workspaceCreation && environment.appMode === "demo") return false;
  if (
    requires.anyResource &&
    !requires.anyResource.some(
      (entry) =>
        (!entry.cloudOnly || environment.appMode !== "self-hosted") &&
        (environment.can(entry.resource, Action.readOwn) || environment.can(entry.resource, Action.readAll)),
    )
  )
    return false;
  if (!requires.resource) return true;
  if (requires.action) return environment.can(requires.resource, requires.action);
  return environment.can(requires.resource, Action.readOwn) || environment.can(requires.resource, Action.readAll);
}
