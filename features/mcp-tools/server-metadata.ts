import { BRAND_ICON_URL, BRAND_NAME } from "@/core/config/brand";
import packageInfo from "@/package.json";

import { DIRECTORY_EMAIL_RECIPIENT_LIMIT } from "./directory/recipient-limit";

export const MCP_SERVER_ICON = {
  src: BRAND_ICON_URL,
  mimeType: "image/png",
  sizes: ["160x160"],
};

export const MCP_SERVER_INFO = {
  name: BRAND_NAME,
  version: packageInfo.version,
  icons: [MCP_SERVER_ICON],
};

export const MCP_DIRECTORY_LISTING_DESCRIPTION = `Customermates is a source-available CRM: with this connector Claude reads and changes CRM records, searches the company Knowledge Base, sends email from a connected Gmail, Outlook or IMAP account only to contacts and thread participants already in the workspace (at most ${DIRECTORY_EMAIL_RECIPIENT_LIMIT} recipients per email, anything else is saved as a draft), and administers the team, roles, routines and webhooks; it does not send chat messages, publish social posts or send connection requests.`;

export const MCP_GET_STARTED_PROMPT_INFO = {
  name: "get-started",
  title: "Get started",
  description: "Personalized CRM kickoff: read the workspace and Knowledge Base, then ask what to focus on",
};

export const MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO = {
  name: "setup-from-template",
  title: "Set up from a template",
  description:
    "Sets up a workspace from a Customermates template: reads the workspace first, proposes the plan and builds only after approval",
  arguments: [
    { name: "template", description: "The template slug, for example client-tracker", required: true },
    {
      name: "workspace",
      description: "Slug or id of the workspace to set up; needed when the account has several workspaces",
      required: false,
    },
  ],
};

export const MCP_TEMPLATE_RESOURCE_INFO = {
  name: "workspace-template",
  uriTemplate: "templates://{slug}",
  title: "Template",
  description:
    "A Customermates template: its language-neutral spec, its text in the workspace language, the compiled setup plan and the follow-up rules",
  mimeType: "application/json",
};
