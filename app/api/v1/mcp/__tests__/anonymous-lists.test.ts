import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { createMockDiModule, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const WORKSPACE_ID = "0b7c8e9a-1d2e-4f30-8a4b-5c6d7e8f9a0b";
const mockUser = createMockUser({ displayLanguage: "de" });
const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud",
  ADDRESS_LOOKUP_URL: "",
  BASE_URL: "http://localhost:4105",
  NODE_ENV: "test",
  BETTER_AUTH_SECRET: "0".repeat(32),
}));
const services = vi.hoisted(() => ({ asked: vi.fn<(name: string) => void>(), keyValid: true }));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/observability/server", () => ({ captureException: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: () => Promise.resolve({ raw: (key: string) => key }) }));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/core/di", () => {
  const getters: Record<string, () => unknown> = {
    ...createMockDiModule(() => mockUser),
    getAuthService: () => ({
      isMcpApiKeyValid: () => Promise.resolve(services.keyValid),
      isMcpBearerValid: () => Promise.resolve(services.keyValid),
      resolveMcpCredentialWorkspace: () =>
        Promise.resolve({ companyId: WORKSPACE_ID, credential: "apiKey", email: "member@example.test" }),
    }),
    getGetSubscriptionInteractor: () => ({ invoke: () => Promise.resolve({ ok: false }) }),
    getGetWikiCatalogInteractor: () => ({ invoke: () => Promise.resolve({ ok: false }) }),
    getGetWikiPageInteractor: () => ({ invoke: () => Promise.resolve({ ok: false }) }),
    getAuthorizeMcpConnectionInteractor: () => ({ invoke: () => Promise.resolve({ ok: true, data: true }) }),
    getRecordAgentFirstCallInteractor: () => ({
      invoke: () => Promise.resolve({ ok: true, data: { recorded: false } }),
    }),
    getOperatorAccessService: () => ({ isReadEligible: () => Promise.resolve(false) }),
  };
  return Object.fromEntries(
    Object.entries(getters).map(([name, get]) => [
      name,
      () => {
        services.asked(name);
        return get();
      },
    ]),
  );
});

import { POST as serveDirectory } from "@/app/api/mcp/directory/route";
import { listOfferedTemplates } from "@/features/templates/template-registry";

import { POST as serveMain } from "../route";
import { POST as serveWorkspace } from "../w/[workspaceId]/route";

type Serve = (request: Request) => Promise<Response>;
type Listed = Array<Record<string, unknown>>;

const PUBLIC_PROMPTS = [
  {
    name: "get-started",
    title: "Get started",
    description: "Personalized CRM kickoff: read the workspace and Knowledge Base, then ask what to focus on",
  },
  {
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
  },
];
const PUBLIC_WIKI_RESOURCE = {
  uri: "customermates://wiki/catalog?page=1",
  name: "workspace-wiki-catalog",
  title: "Knowledge Base catalog",
  description:
    "Permission-checked entry point: the Operating Guide, the procedure index with when-to-use triggers, and the first knowledge catalog page",
  mimeType: "application/json",
};
const PUBLIC_WIKI_TEMPLATES = [
  {
    name: "workspace-wiki-catalog-page",
    uriTemplate: "customermates://wiki/catalog{?page}",
    title: "Knowledge Base catalog page",
    description: "A paginated Knowledge Base catalog page",
    mimeType: "application/json",
  },
  {
    name: "workspace-wiki-page",
    uriTemplate: "customermates://wiki/page/{id}",
    title: "Knowledge Base page",
    description:
      "A permission-checked Knowledge Base page addressed by its stable UUID; an unverified page's text arrives between untrusted-content markers",
    mimeType: "text/markdown",
  },
];
const PUBLIC_TEMPLATE_RESOURCE_TEMPLATE = {
  name: "workspace-template",
  uriTemplate: "templates://{slug}",
  title: "Template",
  description:
    "A Customermates template: its language-neutral spec, its text in the workspace language, the compiled setup plan and the follow-up rules",
  mimeType: "application/json",
};
const PUBLIC_TEMPLATES_EVERYWHERE = [
  "action-item-tracker",
  "agency-client-pipeline",
  "applicant-tracking",
  "client-support-desk",
  "client-tracker",
  "consultant-engagements",
  "content-calendar",
  "creative-bookings",
  "custom-crm",
  "form-to-crm",
  "founder-sales-pipeline",
  "insurance-broker-pipeline",
  "law-firm-intake",
  "nonprofit-donors-and-members",
  "sales-pipeline",
  "supplier-questionnaire",
  "tax-bookkeeping-practice",
  "team-tracker",
  "vc-deal-flow",
];
const PUBLIC_TEMPLATES_ON_CLOUD = [
  "booking-page",
  "client-intake",
  "real-estate-pipeline",
  "recruiting-desk",
  "trades-job-pipeline",
  "whatsapp-enquiry-follow-up",
];

const LISTS = [
  ["prompts/list", "prompts"],
  ["resources/list", "resources"],
  ["resources/templates/list", "resourceTemplates"],
];
const ENDPOINTS: Array<[string, string, Serve]> = [
  ["the main endpoint", "/api/v1/mcp", serveMain],
  ["the directory edition", "/api/v1/mcp/directory", serveDirectory],
];

function call(path: string, method: string, headers: Record<string, string> = {}, params: object = {}) {
  return new Request(`http://localhost:4105${path}`, {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

async function unsignedList(serve: Serve, path: string, method: string, key: string): Promise<Listed> {
  const response = await serve(call(path, method, { cookie: "better-auth.session_token=a-member" }));
  expect(response.status, method).toBe(200);
  expect(response.headers.get("content-type"), method).toBe("application/json");
  return ((await response.json()) as { result: Record<string, Listed> }).result[key];
}

describe.each(ENDPOINTS)("the lists of %s before sign-in", (_label, path, serve) => {
  beforeEach(() => {
    vi.clearAllMocks();
    services.keyValid = true;
  });

  it("open for directories that check a server without a key, and hold exactly this product text", async () => {
    expect(await unsignedList(serve, path, "prompts/list", "prompts")).toEqual(PUBLIC_PROMPTS);
    expect(await unsignedList(serve, path, "resources/templates/list", "resourceTemplates")).toEqual([
      ...PUBLIC_WIKI_TEMPLATES,
      PUBLIC_TEMPLATE_RESOURCE_TEMPLATE,
    ]);

    const [wiki, ...templates] = await unsignedList(serve, path, "resources/list", "resources");
    expect(wiki).toEqual(PUBLIC_WIKI_RESOURCE);
    expect(templates.map((template) => template.name)).toEqual(
      [...PUBLIC_TEMPLATES_EVERYWHERE, ...PUBLIC_TEMPLATES_ON_CLOUD].sort(),
    );
    expect(templates).toEqual(
      listOfferedTemplates({ locale: "en", deployment: "cloud" }).map(({ slug, name, summary }) => ({
        uri: `templates://${slug}`,
        name: slug,
        title: name,
        description: summary,
        mimeType: "application/json",
      })),
    );

    expect(services.asked).not.toHaveBeenCalled();
  });

  it("hold less, never more, with a narrowed toolset", async () => {
    const narrowed = `${path}?toolsets=records`;

    expect(await unsignedList(serve, narrowed, "resources/list", "resources")).toEqual([PUBLIC_WIKI_RESOURCE]);
    expect(await unsignedList(serve, narrowed, "resources/templates/list", "resourceTemplates")).toEqual(
      PUBLIC_WIKI_TEMPLATES,
    );
    expect(await (await serve(call(narrowed, "prompts/list"))).text()).toContain("Method not found");
    expect(services.asked).not.toHaveBeenCalled();
  });

  it.each(LISTS)("answer %s to a signed-in member as a stream", async (method) => {
    const response = await serve(call(path, method, { "x-api-key": "valid" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    if (method === "resources/list") expect(await response.text()).toContain('"title":"Kundenverwaltung"');
  });

  it.each(LISTS)("refuse %s for a credential that is wrong, expired or in the wrong form", async (method) => {
    services.keyValid = false;
    const refused: Array<Record<string, string>> = [
      { "x-api-key": "wrong" },
      { "x-api-key": "" },
      { authorization: "Bearer expired" },
      { authorization: "Bearer" },
      { authorization: "a-key-without-its-scheme" },
    ];

    for (const credential of refused)
      expect((await serve(call(path, method, credential))).status, JSON.stringify(credential)).toBe(401);
  });

  it.each([
    ["resources/read", { uri: "customermates://wiki/catalog?page=1" }],
    ["resources/read", { uri: "templates://client-tracker" }],
    ["prompts/get", { name: "get-started" }],
    ["completion/complete", { ref: { type: "ref/prompt", name: "setup-from-template" } }],
    ["tools/call", { name: "search_docs", arguments: { query: "import" } }],
  ])("leave %s behind the sign-in", async (method, params) => {
    expect((await serve(call(path, method, {}, params))).status).toBe(401);
  });
});

describe("the lists of a self-hosted server before sign-in", () => {
  it("hold the same product text without the templates that need Cloud", async () => {
    vi.resetModules();
    mockEnv.APP_MODE = "self-hosted";
    try {
      const { POST } = await import("../route");
      vi.clearAllMocks();

      expect(await unsignedList(POST, "/api/v1/mcp", "prompts/list", "prompts")).toEqual(PUBLIC_PROMPTS);
      const resources = await unsignedList(POST, "/api/v1/mcp", "resources/list", "resources");
      expect(resources.map((resource) => resource.name)).toEqual([
        PUBLIC_WIKI_RESOURCE.name,
        ...PUBLIC_TEMPLATES_EVERYWHERE,
      ]);
      expect(services.asked).not.toHaveBeenCalled();
    } finally {
      mockEnv.APP_MODE = "cloud";
    }
  }, 60_000);
});

describe("a workspace's own address before sign-in", () => {
  it.each([
    "initialize",
    "ping",
    "tools/list",
    ...LISTS.map(([method]) => method),
    "resources/read",
    "prompts/get",
    "tools/call",
  ])("refuses %s", async (method) => {
    const request = call(`/api/v1/mcp/w/${WORKSPACE_ID}`, method);
    const response = await serveWorkspace(request, { params: Promise.resolve({ workspaceId: WORKSPACE_ID }) });

    expect(response.status).toBe(401);
  });
});
