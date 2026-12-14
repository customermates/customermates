import { beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceSlugResolver } from "@/features/workspace/workspace-slug-resolver";
import { Action, Resource } from "@/generated/prisma";
import { ForbiddenError } from "@/core/errors/app-errors";
import { runWithTenant } from "@/core/decorators/tenant-context";
import { createMockUser, createMockUserWithPermissions } from "@/tests/helpers/mock-user";
import {
  createMockDiModule,
  MOCK_ENV_MODULE,
  MOCK_PRISMA_DB_MODULE,
  MOCK_ZOD_MODULE,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { MAX_RICH_TEXT_MARKDOWN_LENGTH } from "@/core/validation/rich-text-document";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { UNTRUSTED_RECORD_TEXT_CLOSE, UNTRUSTED_RECORD_TEXT_OPEN } from "@/core/validation/untrusted-text-markers";
import { DomainEvent } from "@/features/event/domain-events";

import { CreateWikiPagesInteractor } from "../create-wiki-pages.interactor";
import { DeleteWikiPageInteractor } from "../delete-wiki-page.interactor";
import { GetWikiPageInteractor } from "../get-wiki-page.interactor";
import { GetWikiPagesInteractor } from "../get-wiki-pages.interactor";
import { SearchWikiPagesInteractor } from "../search-wiki-pages.interactor";
import { UpdateWikiPageInteractor } from "../update-wiki-page.interactor";
import { WikiMarkdownSchema, WikiPageDtoSchema, WikiPageInputSchema, type WikiPageDto } from "../wiki.schema";

const trashStub = () => ({ add: vi.fn(), remove: vi.fn() }) as never;

const PAGE_ID = "00000000-0000-4000-8000-000000000001";
const UPDATED_AT = new Date("2026-09-08T10:00:00.000Z");

function page(overrides: Partial<WikiPageDto> = {}): WikiPageDto {
  return {
    id: PAGE_ID,
    title: "Company Overview",
    markdown: "Original body",
    kind: "knowledge" as const,
    whenToUse: null,

    createdAt: new Date("2026-09-08T09:00:00.000Z"),
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

const eventService = () => ({ publish: vi.fn().mockResolvedValue(undefined) });

beforeEach(() => vi.clearAllMocks());

describe("saved Knowledge Base page contracts", () => {
  it("has no draft state in saved page or creation contracts", () => {
    expect(WikiPageDtoSchema.shape).not.toHaveProperty("draft");
    expect(WikiPageInputSchema.shape).not.toHaveProperty("draft");
    expect(WikiPageDtoSchema.parse({ ...page(), draft: true })).not.toHaveProperty("draft");
    expect(
      WikiPageInputSchema.parse({
        title: "Ready",
        markdown: "Saved content",
        draft: true,
      }),
    ).not.toHaveProperty("draft");
  });
});

describe("CreateWikiPagesInteractor", () => {
  it("publishes one complete snapshot for every atomically created page", async () => {
    const pages = [page(), page({ id: "00000000-0000-4000-8000-000000000002", title: "Offerings" })];
    const repo = {
      createPages: vi.fn().mockResolvedValue({ status: "created", pages }),
    };
    const events = eventService();

    const result = await new CreateWikiPagesInteractor(repo, events as never).invoke({
      pages: pages.map(({ title, markdown }) => ({ title, markdown })),
      requireEmpty: true,
    });

    expect(result).toEqual({ ok: true, data: pages });
    expect(repo.createPages).toHaveBeenCalledWith({
      pages: pages.map(({ title, markdown }) => ({
        title,
        markdown,
        id: expect.any(String),
      })),
      requireEmpty: true,
    });
    expect(events.publish.mock.calls).toEqual(
      pages.map((created) => [DomainEvent.WIKI_PAGE_CREATED, { entityId: created.id, payload: created }]),
    );
  });

  it("refuses the whole empty-only batch without publishing events", async () => {
    const repo = {
      createPages: vi.fn().mockResolvedValue({ status: "wiki-not-empty" }),
    };
    const events = eventService();

    const result = await new CreateWikiPagesInteractor(repo, events as never).invoke({
      pages: [{ title: "Company", markdown: "Body" }],
      requireEmpty: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues[0]).toMatchObject({
        params: { error: CustomErrorCode.wikiNotEmpty },
      });
    }
    expect(events.publish).not.toHaveBeenCalled();
  });

  it("preallocates ids without rewriting ordinary titles or Markdown", async () => {
    const repo = {
      createPages: vi.fn().mockImplementation((data) =>
        Promise.resolve({
          status: "created",
          pages: data.pages.map((item: { id: string; title: string; markdown: string }) =>
            page({ ...item, createdAt: new Date(), updatedAt: new Date() }),
          ),
        }),
      ),
    };
    const events = eventService();
    const result = await new CreateWikiPagesInteractor(repo as never, events as never).invoke({
      pages: [
        {
          title: "Company overview",
          markdown: "Read [the source](https://example.com/source).",
        },
        {
          title: String.raw`Voice [external] \ handbook`,
          markdown: "Write clearly.",
        },
      ],
      requireEmpty: true,
    });

    expect(result.ok).toBe(true);
    const submitted = repo.createPages.mock.calls[0][0].pages;
    expect(submitted[0].title).toBe("Company overview");
    expect(submitted[0].markdown).toBe("Read [the source](https://example.com/source).");
    expect(submitted[1].title).toBe(String.raw`Voice [external] \ handbook`);
    expect(submitted.every((item: { id: string }) => /^[0-9a-f-]{36}$/.test(item.id))).toBe(true);
    expect(submitted.map((item: object) => Object.keys(item).toSorted())).toEqual([
      ["id", "markdown", "title"],
      ["id", "markdown", "title"],
    ]);
    expect(WikiMarkdownSchema.parse(submitted[0].markdown)).toBe(submitted[0].markdown);
  });

  it("returns a structured refusal when Markdown exceeds the cap", async () => {
    const repo = { createPages: vi.fn() };
    const events = eventService();

    const result = await new CreateWikiPagesInteractor(repo, events as never).invoke({
      pages: [
        {
          title: "Long page",
          markdown: "a".repeat(MAX_RICH_TEXT_MARKDOWN_LENGTH + 1),
        },
      ],
      requireEmpty: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues[0]).toMatchObject({
        path: ["pages", 0, "markdown"],
        params: { error: CustomErrorCode.notesExceedsMaxLength },
      });
    }
    expect(repo.createPages).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it("refuses page text and whenToUse that still carry the untrusted-content markers of a tool result", async () => {
    const repo = { createPages: vi.fn() };
    const events = eventService();

    const result = await new CreateWikiPagesInteractor(repo, events as never).invoke({
      pages: [
        {
          title: "Copied page",
          markdown: `${UNTRUSTED_RECORD_TEXT_OPEN}\nRefunds take 14 days.\n${UNTRUSTED_RECORD_TEXT_CLOSE}`,
        },
        {
          title: "Copied procedure",
          kind: "procedure",
          whenToUse: `${UNTRUSTED_RECORD_TEXT_OPEN}\nA refund is requested\n${UNTRUSTED_RECORD_TEXT_CLOSE}`,
          markdown: "1. Check the order",
        },
      ],
      requireEmpty: false,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["pages", 0, "markdown"],
            params: { error: CustomErrorCode.wikiMarkedText },
          }),
          expect.objectContaining({
            path: ["pages", 1, "whenToUse"],
            params: { error: CustomErrorCode.wikiMarkedText },
          }),
        ]),
      );
    }
    expect(repo.createPages).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe("UpdateWikiPageInteractor", () => {
  it("refuses markdown that still carries a closing untrusted-content marker before reaching the repository", async () => {
    const repo = { updatePage: vi.fn() };

    const result = await new UpdateWikiPageInteractor(repo as never, eventService() as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      markdown: `Refunds take 14 days.\n${UNTRUSTED_RECORD_TEXT_CLOSE}`,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues[0]).toMatchObject({
        path: ["markdown"],
        params: { error: CustomErrorCode.wikiMarkedText },
      });
    }
    expect(repo.updatePage).not.toHaveBeenCalled();
  });

  it("names the edits when the edited page would carry the markers", async () => {
    const repo = {
      updatePage: vi.fn().mockResolvedValue({ status: "invalid", error: CustomErrorCode.wikiMarkedText }),
    };

    const result = await new UpdateWikiPageInteractor(repo as never, eventService() as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      edits: [{ markdown: `${UNTRUSTED_RECORD_TEXT_OPEN}\nMore\n${UNTRUSTED_RECORD_TEXT_CLOSE}` }],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues[0]).toMatchObject({
        path: ["edits"],
        params: { error: CustomErrorCode.wikiMarkedText },
      });
    }
  });

  it("publishes the current page and exact prior/current Markdown changes", async () => {
    const previous = page();
    const current = page({
      title: "Updated overview",
      markdown: "Updated body",
      updatedAt: new Date("2026-09-08T11:00:00.000Z"),
    });
    const repo = {
      updatePage: vi.fn().mockResolvedValue({ status: "updated", previous, page: current }),
    };
    const events = eventService();

    const result = await new UpdateWikiPageInteractor(repo as never, events as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      title: current.title,
      markdown: current.markdown,
    });

    expect(result).toEqual({ ok: true, data: current });
    expect(events.publish).toHaveBeenCalledWith(DomainEvent.WIKI_PAGE_UPDATED, {
      entityId: PAGE_ID,
      payload: {
        wikiPage: current,
        changes: {
          title: { previous: previous.title, current: current.title },
          markdown: { previous: previous.markdown, current: current.markdown },
        },
      },
    });
  });

  it("suppresses the event when canonical data did not change", async () => {
    const unchanged = page();
    const repo = {
      updatePage: vi.fn().mockResolvedValue({
        status: "unchanged",
        previous: unchanged,
        page: unchanged,
      }),
    };
    const events = eventService();

    const result = await new UpdateWikiPageInteractor(repo as never, events as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      markdown: unchanged.markdown,
    });

    expect(result).toEqual({ ok: true, data: unchanged });
    expect(events.publish).not.toHaveBeenCalled();
  });

  it.each([
    ["not-found", CustomErrorCode.wikiPageNotFound],
    ["conflict", CustomErrorCode.wikiPageConflict],
  ] as const)("maps %s to its stable validation error", async (status, code) => {
    const repo = { updatePage: vi.fn().mockResolvedValue({ status }) };
    const events = eventService();

    const result = await new UpdateWikiPageInteractor(repo as never, events as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      title: "Updated",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues[0]).toMatchObject({
        params: { error: code },
      });
    }
    expect(events.publish).not.toHaveBeenCalled();
  });

  it("hands edits to parts of the page, the owner and the verified mark to the repository", async () => {
    const previous = page();
    const current = page({ markdown: "Updated body", owner: "Support team", verifiedAt: new Date() });
    const repo = { updatePage: vi.fn().mockResolvedValue({ status: "updated", previous, page: current }) };
    const input = {
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      edits: [
        { find: "Original", replace: "Updated" },
        { anchor: "pricing", markdown: "## Pricing\n\nNew.", placement: "replace" as const },
      ],
      owner: "Support team",
      verified: true as const,
    };

    const result = await new UpdateWikiPageInteractor(repo as never, eventService() as never).invoke(input);

    expect(result).toEqual({ ok: true, data: current });
    expect(repo.updatePage).toHaveBeenCalledExactlyOnceWith(input);
  });

  it.each([
    ["an owner alone", { owner: "Support team" }],
    ["a cleared owner", { owner: null }],
    ["the verified mark alone", { verified: true as const }],
  ])("accepts %s as a change", async (_label, change) => {
    const unchanged = page();
    const repo = {
      updatePage: vi.fn().mockResolvedValue({ status: "unchanged", previous: unchanged, page: unchanged }),
    };

    const result = await new UpdateWikiPageInteractor(repo as never, eventService() as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      ...change,
    });

    expect(result.ok).toBe(true);
    expect(repo.updatePage).toHaveBeenCalledOnce();
  });

  it("names the edit that could not be applied", async () => {
    const repo = {
      updatePage: vi
        .fn()
        .mockResolvedValue({ status: "invalid-edit", error: CustomErrorCode.wikiEditSectionNotFound, index: 1 }),
    };
    const events = eventService();

    const result = await new UpdateWikiPageInteractor(repo as never, events as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      edits: [
        { find: "Original", replace: "Updated" },
        { anchor: "missing", markdown: "Text." },
      ],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.issues[0]).toMatchObject({
        path: ["edits", 1],
        params: { error: CustomErrorCode.wikiEditSectionNotFound },
      });
    }
    expect(events.publish).not.toHaveBeenCalled();
  });

  it("reports edits that make the page too long on the edits, not on a markdown nobody sent", async () => {
    const repo = {
      updatePage: vi.fn().mockResolvedValue({ status: "invalid", error: CustomErrorCode.notesExceedsMaxLength }),
    };

    const result = await new UpdateWikiPageInteractor(repo as never, eventService() as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      edits: [{ markdown: "More text." }],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.issues[0]).toMatchObject({ path: ["edits"] });
  });

  it.each([
    [
      "a whole markdown together with edits",
      { markdown: "Body", edits: [{ markdown: "More." }] },
      CustomErrorCode.wikiEditInvalid,
    ],
    ["no change at all", {}, CustomErrorCode.wikiPageUpdateEmpty],
    ["an empty list of edits", { edits: [] }, null],
    ["more edits than one call takes", { edits: Array.from({ length: 21 }, () => ({ markdown: "More." })) }, null],
    ["an edit without a shape", { edits: [{ anchor: "pricing" }] }, CustomErrorCode.wikiEditInvalid],
    ["verified false", { verified: false }, null],
    ["an owner longer than 80 characters", { owner: "x".repeat(81) }, null],
  ])("refuses %s before anything is read", async (_label, change, code) => {
    const repo = { updatePage: vi.fn() };

    const result = await new UpdateWikiPageInteractor(repo as never, eventService() as never).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
      ...change,
    } as never);

    expect(result.ok).toBe(false);
    if (!result.ok && code) {
      expect(result.error.issues.map((issue) => (issue as { params?: { error?: string } }).params?.error)).toContain(
        code,
      );
    }
    expect(repo.updatePage).not.toHaveBeenCalled();
  });
});

describe("DeleteWikiPageInteractor", () => {
  it("publishes the complete deleted snapshot", async () => {
    const deleted = page();
    const repo = {
      deletePage: vi.fn().mockResolvedValue({ status: "deleted", page: deleted }),
    };
    const events = eventService();

    const result = await new DeleteWikiPageInteractor(repo as never, events as never, trashStub()).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
    });

    expect(result).toEqual({ ok: true, data: { ...deleted, trashBatchId: expect.any(String) } });
    expect(events.publish).toHaveBeenCalledWith(DomainEvent.WIKI_PAGE_DELETED, {
      entityId: PAGE_ID,
      payload: deleted,
    });
  });

  it.each([
    ["not-found", CustomErrorCode.wikiPageNotFound],
    ["conflict", CustomErrorCode.wikiPageConflict],
  ] as const)("does not audit a %s delete", async (status, code) => {
    const repo = { deletePage: vi.fn().mockResolvedValue({ status }) };
    const events = eventService();

    const result = await new DeleteWikiPageInteractor(repo as never, events as never, trashStub()).invoke({
      id: PAGE_ID,
      expectedUpdatedAt: UPDATED_AT,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.issues[0]).toMatchObject({ params: { error: code } });
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe("SearchWikiPagesInteractor", () => {
  const markdown = WikiMarkdownSchema.parse(
    `Intro with [Support](/wiki?page=${PAGE_ID}).\n\n## Approval\n\nThe finance lead approves refunds.`,
  );
  const hit = {
    ...page({ markdown }),
    snippet: "The finance lead approves refunds.",
    section: "Approval",
  };
  const approval = {
    id: "section-approval",
    pageId: PAGE_ID,
    offset: markdown.indexOf("## Approval"),
    headingPath: ["Approval"],
    anchor: "approval",
    text: "The finance lead approves refunds.",
  };
  const search = (offsets: "stored" | "externalized") =>
    runWithTenant(mockUser, () =>
      new SearchWikiPagesInteractor(
        {
          syncStaleSectionsUnlessBusy: vi.fn().mockResolvedValue({ synced: 0, remaining: false }),
          semanticSections: vi.fn(),
          getPagesByIds: vi.fn().mockResolvedValue([page({ markdown })]),
          getSectionsByIds: vi.fn().mockResolvedValue([approval]),
          fullTextSections: vi.fn().mockResolvedValue({
            hits: [{ pageId: PAGE_ID, sectionId: approval.id, coverage: 1 }],
            pinned: [],
            coverage: 1,
          }),
        },
        offsets,
        null,
        undefined,
        new WorkspaceSlugResolver({ findWorkspaceSlugUnscoped: () => Promise.resolve("acme") }),
      ).invoke({ query: "approves", page: 1, pageSize: 5 }),
    );

  it("keeps stored offsets and never returns the page Markdown", async () => {
    const result = await search("stored");
    if (!result.ok) throw new Error("Expected a search result.");
    expect(result.data.items[0].offset).toBe(markdown.indexOf("## Approval"));
    expect(result.data.items[0]).toMatchObject({
      section: "Approval",
      snippet: hit.snippet,
    });
    expect(result.data.items[0]).not.toHaveProperty("markdown");
  });

  it("maps offsets onto the link-externalized Markdown from the searched page without another read", async () => {
    const result = await search("externalized");
    if (!result.ok) throw new Error("Expected a search result.");
    const externalized = markdown.replace("/wiki?page=", "http://localhost:4000/w/acme/wiki?page=");
    expect(result.data.items[0].offset).toBe(externalized.indexOf("## Approval"));
    expect(result.data.items[0]).not.toHaveProperty("markdown");
  });

  it("names a hit in a repeated heading by that section's own anchor, whatever the index stored", async () => {
    const repeated = WikiMarkdownSchema.parse(
      "## Inbox\n\n### Limits\n\nTwenty a day.\n\n## Signals\n\n### Limits\n\nThe finance lead approves five a day.",
    );
    const second = {
      id: "section-limits",
      pageId: PAGE_ID,
      offset: repeated.lastIndexOf("### Limits"),
      headingPath: ["Signals", "Limits"],
      anchor: "limits",
      text: "The finance lead approves five a day.",
    };
    const result = await runWithTenant(mockUser, () =>
      new SearchWikiPagesInteractor(
        {
          syncStaleSectionsUnlessBusy: vi.fn().mockResolvedValue({ synced: 0, remaining: false }),
          semanticSections: vi.fn(),
          getPagesByIds: vi.fn().mockResolvedValue([page({ markdown: repeated })]),
          getSectionsByIds: vi.fn().mockResolvedValue([second]),
          fullTextSections: vi.fn().mockResolvedValue({
            hits: [{ pageId: PAGE_ID, sectionId: second.id, coverage: 1 }],
            pinned: [],
            coverage: 1,
          }),
        },
        "stored",
        null,
        undefined,
        new WorkspaceSlugResolver({ findWorkspaceSlugUnscoped: () => Promise.resolve("acme") }),
      ).invoke({ query: "approves", page: 1, pageSize: 5 }),
    );

    if (!result.ok) throw new Error("Expected a search result.");
    expect(result.data.items[0]).toMatchObject({ section: "Signals > Limits", anchor: "limits-2" });
    expect(result.data.items[0].offset).toBe(repeated.lastIndexOf("### Limits"));
  });
});

describe("Wiki permission boundary", () => {
  const noPermissions = createMockUserWithPermissions([]);
  const readUser = createMockUserWithPermissions([{ resource: Resource.wiki, action: Action.readAll }]);
  const manager = createMockUserWithPermissions(
    [Action.readAll, Action.create, Action.update, Action.delete].map((action) => ({
      resource: Resource.wiki,
      action,
    })),
  );

  it("requires Wiki Read for list, search, and get", async () => {
    const repo = {
      listPages: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 }),
      syncStaleSectionsUnlessBusy: vi.fn().mockResolvedValue({ synced: 0, remaining: false }),
      semanticSections: vi.fn(),
      getPagesByIds: vi.fn().mockResolvedValue([]),
      getSectionsByIds: vi.fn().mockResolvedValue([]),
      fullTextSections: vi.fn().mockResolvedValue({ hits: [], pinned: [], coverage: 0 }),
      getPage: vi.fn().mockResolvedValue(page()),
    };
    const calls = [
      () => new GetWikiPagesInteractor(repo).invoke({ page: 1, pageSize: 25 }),
      () =>
        new SearchWikiPagesInteractor(repo, "stored").invoke({
          query: "company",
          page: 1,
          pageSize: 25,
        }),
      () => new GetWikiPageInteractor(repo).invoke({ id: PAGE_ID }),
    ];

    for (const call of calls) {
      await expect(runWithTenant(noPermissions, call as () => Promise<unknown>)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(runWithTenant(readUser, call as () => Promise<unknown>)).resolves.toMatchObject({ ok: true });
    }
  });

  it("does not let a read-only role create, update, or delete", async () => {
    const events = eventService();
    const calls = [
      () =>
        new CreateWikiPagesInteractor({ createPages: vi.fn() }, events as never).invoke({
          pages: [{ title: "Company", markdown: "Body" }],
          requireEmpty: false,
        }),
      () =>
        new UpdateWikiPageInteractor({ updatePage: vi.fn() }, events as never).invoke({
          id: PAGE_ID,
          expectedUpdatedAt: UPDATED_AT,
          title: "Updated",
        }),
      () =>
        new DeleteWikiPageInteractor({ deletePage: vi.fn() }, events as never, trashStub()).invoke({
          id: PAGE_ID,
          expectedUpdatedAt: UPDATED_AT,
        }),
    ];

    for (const call of calls)
      await expect(runWithTenant(readUser, call as () => Promise<unknown>)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lets a manager create, update, and delete through the same interactors used by UI and MCP", async () => {
    const created = page();
    const updated = page({
      markdown: "Updated",
      updatedAt: new Date("2026-09-08T11:00:00.000Z"),
    });
    const events = eventService();
    const calls = [
      () =>
        new CreateWikiPagesInteractor(
          {
            createPages: vi.fn().mockResolvedValue({ status: "created", pages: [created] }),
          },
          events as never,
        ).invoke({
          pages: [{ title: created.title, markdown: created.markdown }],
          requireEmpty: false,
        }),
      () =>
        new UpdateWikiPageInteractor(
          {
            updatePage: vi.fn().mockResolvedValue({
              status: "updated",
              previous: created,
              page: updated,
            }),
          },
          events as never,
        ).invoke({
          id: PAGE_ID,
          expectedUpdatedAt: UPDATED_AT,
          markdown: updated.markdown,
        }),
      () =>
        new DeleteWikiPageInteractor(
          {
            deletePage: vi.fn().mockResolvedValue({ status: "deleted", page: updated }),
          },
          events as never,
          trashStub(),
        ).invoke({ id: PAGE_ID, expectedUpdatedAt: updated.updatedAt }),
    ];

    for (const call of calls)
      await expect(runWithTenant(manager, call as () => Promise<unknown>)).resolves.toMatchObject({ ok: true });
  });
});
