type Messages = Record<string, unknown>;

export const PUBLIC_PAGE_MESSAGES = [
  "AcquisitionConsent",
  "BrowserFrame",
  "Common.actions",
  "Common.ariaLabels",
  "Common.imageAlt",
  "Common.inputs",
  "Common.language",
  "Common.locales",
  "Common.sidebar",
  "Common.themes",
  "ContactPage.form",
  "DocsPage",
  "DocsSidebar",
  "ErrorCard",
  "Footer",
  "KeyboardShortcuts.then",
  "NavigationBar.docs",
  "NavigationBar.pricing",
  "NavigationBar.public",
  "UserAvatar.home",
  "UserAvatar.signOut",
] as const;

export const ENTRY_PAGE_MESSAGES = [
  "AuthMethods",
  "AuthSocialErrors",
  "Common.actions",
  "Common.ariaLabels",
  "Common.imageAlt",
  "Common.inputs",
  "Common.language",
  "Common.locales",
  "Common.notifications",
  "Common.sidebar",
  "Common.themes",
  "DocsSidebar",
  "EmailCode",
  "ErrorCard",
  "KeyboardShortcuts.then",
  "Loading",
  "NavigationBar.docs",
  "NavigationBar.pricing",
  "NavigationBar.public",
  "SignInForm",
  "SignUpForm",
  "UserAvatar.home",
  "UserAvatar.signOut",
  "VerifyEmailCard",
] as const;

export const VISITOR_PAGE_MESSAGES = [
  "Common.actions",
  "Common.ariaLabels",
  "Common.creditsBelowMinimum",
  "ErrorCard",
  "Loading",
  "PublicBooking",
  "PublicForm",
  "PublicLink.upsell",
] as const;

export const CONNECT_AGENT_PAGE_MESSAGES = ["AgentStart", "Common.actions", "Common.creditsBelowMinimum"] as const;

function partsOf(group: unknown): Messages {
  return group && typeof group === "object" ? (group as Messages) : {};
}

export function pickMessages(messages: Messages, scope: readonly string[]): Messages {
  const picked: Messages = {};
  for (const path of scope) {
    const [group, part] = path.split(".");
    if (!(group in messages)) continue;
    if (part === undefined) picked[group] = messages[group];
    else if (part in partsOf(messages[group]))
      picked[group] = { ...partsOf(picked[group]), [part]: partsOf(messages[group])[part] };
  }
  return picked;
}
