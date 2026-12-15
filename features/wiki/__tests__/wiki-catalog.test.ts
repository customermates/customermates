import { beforeEach, describe, expect, it, vi } from "vitest";

import { Action, Resource } from "@/generated/prisma";
import { ForbiddenError } from "@/core/errors/app-errors";
import { runWithTenant } from "@/core/decorators/tenant-context";
import { createMockUser, createMockUserWithPermissions } from "@/tests/helpers/mock-user";
import { createMockDiModule, MOCK_ENV_MODULE, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();
vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);

import { GetWikiCatalogInteractor } from "../get-wiki-catalog.interactor";
import { wikiExcerpt, wikiPlainText } from "../wiki-content";
import { WorkspaceSlugResolver } from "@/features/workspace/workspace-slug-resolver";

const slugs = () => new WorkspaceSlugResolver({ findWorkspaceSlugUnscoped: () => Promise.resolve("acme") });

const id = "00000000-0000-4000-8000-000000000001";
const page = {
  id,
  title: "Voice and tone",
  markdown: "# Voice and tone\n\nWrite **clearly** and [helpfully](https://example.com).\n\nPrivate details later.",
  createdAt: new Date("2026-09-13T10:00:00Z"),
  updatedAt: new Date("2026-09-13T11:00:00Z"),
};

const NO_OPERATING_PAGES = { guide: null, procedures: [], proceduresTotal: 0 };

beforeEach(() => vi.clearAllMocks());

describe("Wiki catalog content", () => {
  it("derives a plain first paragraph without headings, link targets, or later content", () => {
    expect(wikiExcerpt(page.markdown)).toBe("Write clearly and helpfully.");
    expect(wikiPlainText(page.markdown)).toBe("Voice and tone Write clearly and helpfully. Private details later.");
  });

  it("keeps Unicode excerpts within 200 characters without splitting a surrogate pair", () => {
    const excerpt = wikiExcerpt("a".repeat(198) + "😀".repeat(20));
    expect(excerpt.length).toBeLessThanOrEqual(200);
    expect(excerpt).toBe("a".repeat(198) + "…");
    expect(wikiExcerpt("")).toBe("");
    expect(wikiExcerpt("# Only a heading")).toBe("Only a heading");
  });
});

describe("GetWikiCatalogInteractor", () => {
  it("returns bounded navigation data and stable page URLs with explicit continuation", async () => {
    const repo = {
      listCatalogPages: vi.fn().mockResolvedValue({ items: [page], total: 11 }),
      loadOperatingPages: vi.fn().mockResolvedValue(NO_OPERATING_PAGES),
    };
    const result = await new GetWikiCatalogInteractor(repo, slugs()).invoke({ page: 1 });
    expect(result).toEqual({
      ok: true,
      data: {
        guide: null,
        procedures: { items: [], total: 0, truncated: false },
        items: [
          {
            id,
            title: page.title,
            excerpt: "Write clearly and helpfully.",
            url: `http://localhost:4000/w/acme/wiki?page=${id}`,
            createdAt: page.createdAt,
            updatedAt: page.updatedAt,
          },
        ],
        total: 11,
        page: 1,
        nextPage: 2,
        truncated: true,
      },
    });
    expect(JSON.stringify(result)).not.toContain("Private details later");
    expect(JSON.stringify(result)).not.toContain("markdown");
  });

  it("reports an empty catalog and the final page without false continuation", async () => {
    const repo = {
      listCatalogPages: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      loadOperatingPages: vi.fn().mockResolvedValue(NO_OPERATING_PAGES),
    };
    expect(await new GetWikiCatalogInteractor(repo, slugs()).invoke({ page: 1 })).toMatchObject({
      ok: true,
      data: { items: [], total: 0, nextPage: null, truncated: false },
    });
    repo.listCatalogPages.mockResolvedValue({ items: [page], total: 11 });
    expect(await new GetWikiCatalogInteractor(repo, slugs()).invoke({ page: 2 })).toMatchObject({
      ok: true,
      data: { total: 11, page: 2, nextPage: null, truncated: false },
    });
  });

  it("requires Wiki Read before querying titles or counts and accepts the read-only role", async () => {
    const repo = {
      listCatalogPages: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      loadOperatingPages: vi.fn().mockResolvedValue(NO_OPERATING_PAGES),
    };
    const interactor = new GetWikiCatalogInteractor(repo, slugs());
    await expect(
      runWithTenant(createMockUserWithPermissions([]), () => interactor.invoke({ page: 1 })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(repo.listCatalogPages).not.toHaveBeenCalled();
    await expect(
      runWithTenant(createMockUserWithPermissions([{ resource: Resource.wiki, action: Action.readAll }]), () =>
        interactor.invoke({ page: 1 }),
      ),
    ).resolves.toMatchObject({ ok: true });
  });

  it("adds the published guide slice and the procedure index to the first catalog page only", async () => {
    const guideMarkdown = `${"Always answer in the customer's language.\n".repeat(80)}Escalate outages to the on-call lead.`;
    const repo = {
      listCatalogPages: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      loadOperatingPages: vi.fn().mockResolvedValue({
        guide: { ...page, title: "Operating Guide", kind: "guide", markdown: guideMarkdown },
        procedures: [
          { ...page, title: "Refunds", kind: "procedure", whenToUse: "Use when a customer wants money back." },
        ],
        proceduresTotal: 21,
      }),
    };
    const first = await new GetWikiCatalogInteractor(repo, slugs()).invoke({ page: 1 });
    if (!first.ok) throw new Error("catalog failed");
    expect(repo.loadOperatingPages).toHaveBeenCalledWith(20);
    expect(first.data.guide?.title).toBe("Operating Guide");
    expect(new TextEncoder().encode(first.data.guide?.markdown).byteLength).toBeLessThanOrEqual(2_400);
    expect(first.data.guide?.markdown.endsWith("language.")).toBe(true);
    expect(first.data.guide?.nextOffset).toBe(first.data.guide?.markdown.length);
    expect(first.data.procedures).toEqual({
      items: [
        {
          id,
          title: "Refunds",
          url: `http://localhost:4000/w/acme/wiki?page=${id}`,
          whenToUse: "Use when a customer wants money back.",
          updatedAt: page.updatedAt,
        },
      ],
      total: 21,
      truncated: true,
    });

    repo.loadOperatingPages.mockClear();
    const second = await new GetWikiCatalogInteractor(repo, slugs()).invoke({ page: 2 });
    expect(repo.loadOperatingPages).not.toHaveBeenCalled();
    expect(second).toMatchObject({ ok: true });
    expect(second.ok && "guide" in second.data).toBe(false);
  });

  it("rejects invalid pagination before querying", async () => {
    const repo = {
      listCatalogPages: vi.fn(),
      loadOperatingPages: vi.fn(),
    };
    expect(await new GetWikiCatalogInteractor(repo, slugs()).invoke({ page: 0 })).toMatchObject({ ok: false });
    expect(repo.listCatalogPages).not.toHaveBeenCalled();
  });
});
