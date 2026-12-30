import type { McpServer as EarlierMcpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { ResourceTemplate as EarlierResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  McpServer as ModernMcpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate as ModernResourceTemplate,
} from "@modelcontextprotocol/server";
import { z } from "zod";

export type AnyMcpServer = EarlierMcpServer | ModernMcpServer;

type McpResourceVariables = Record<string, string | string[]>;

type ListedMcpResource = { uri: string; name: string; title: string; description: string; mimeType: string };

type McpResourceAddress =
  | { uri: string }
  | {
      uriTemplate: string;
      list?: () => Promise<{ resources: ListedMcpResource[] }>;
      complete?: Record<string, (value: string) => string[]>;
    };

type McpResource = McpResourceAddress & {
  name: string;
  title: string;
  description: string;
  mimeType: string;
  notFoundMessage: string;
  read: (variables: McpResourceVariables) => Promise<string | null>;
};

type McpPromptArguments = Record<string, string | undefined>;

type McpPrompt = { name: string; title: string; description: string } & (
  | { argsSchema?: undefined; read: () => string }
  | {
      argsSchema: Record<string, z.ZodType<string | undefined>>;
      notFoundMessage: string;
      read: (args: McpPromptArguments) => Promise<string | null>;
    }
);

export function isModernMcpServer(server: AnyMcpServer): server is ModernMcpServer {
  return server instanceof ModernMcpServer;
}

function promptMessage(text: string) {
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text } }] };
}

export function registerMcpPrompt(server: AnyMcpServer, prompt: McpPrompt) {
  const { name, title, description } = prompt;

  if (!prompt.argsSchema) {
    const answer = () => promptMessage(prompt.read());
    if (isModernMcpServer(server)) server.registerPrompt(name, { title, description }, answer);
    else server.registerPrompt(name, { title, description }, answer);
    return;
  }

  const { argsSchema, notFoundMessage, read } = prompt;
  const answer = async (args: McpPromptArguments) => {
    const text = await read(args);
    if (text !== null) return promptMessage(text);
    throw isModernMcpServer(server)
      ? new ProtocolError(ProtocolErrorCode.InvalidParams, notFoundMessage)
      : new Error(notFoundMessage);
  };
  if (isModernMcpServer(server))
    server.registerPrompt(name, { title, description, argsSchema: z.object(argsSchema) }, answer);
  else server.registerPrompt(name, { title, description, argsSchema }, answer);
}

export function registerMcpResource(server: AnyMcpServer, resource: McpResource) {
  const { name, title, description, mimeType, notFoundMessage, read } = resource;
  const config = { title, description, mimeType };
  const contents = async (uri: URL, variables: McpResourceVariables) => {
    const text = await read(variables);
    if (text !== null) return { contents: [{ uri: uri.href, mimeType, text }] };
    throw isModernMcpServer(server) ? new ResourceNotFoundError(uri.href, notFoundMessage) : new Error(notFoundMessage);
  };

  if ("uri" in resource) {
    const readOne = (uri: URL) => contents(uri, {});
    if (isModernMcpServer(server)) server.registerResource(name, resource.uri, config, readOne);
    else server.registerResource(name, resource.uri, config, readOne);
    return;
  }

  const { uriTemplate, list, complete } = resource;
  if (isModernMcpServer(server))
    server.registerResource(name, new ModernResourceTemplate(uriTemplate, { list, complete }), config, contents);
  else server.registerResource(name, new EarlierResourceTemplate(uriTemplate, { list, complete }), config, contents);
}
