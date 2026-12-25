import { describe, it, expect, vi } from "vitest";
import { MOCK_ENV_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => MOCK_ENV_MODULE);

import { paginateStep, UNIPILE_EMAIL_MAX_LIMIT, UNIPILE_MAX_LIMIT } from "../paginate";
import { UnipileRequestError } from "../../../unipile-request-error";

function page(count: number, nextCursor?: string) {
  return { data: Array.from({ length: count }, (_, index) => ({ id: `${index}` })), next_cursor: nextCursor };
}

function cursorPaginationError() {
  return new UnipileRequestError(
    400,
    "provider/invalid_parameters",
    '{"object":"Error","status":400,"type":"provider/invalid_parameters","title":"Invalid parameters","detail":"Google Calendar use cursor for pagination.","req_id":"req-9jg"}',
  );
}

describe("paginateStep", () => {
  it("follows next_cursor while the provider keeps returning one", async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce(page(UNIPILE_MAX_LIMIT, "c1")).mockResolvedValueOnce(page(3));
    const handled: unknown[] = [];

    const result = await paginateStep({
      startCursor: null,
      limit: UNIPILE_MAX_LIMIT,
      fetchPage,
      handleItem: (item) => {
        handled.push(item);

        return Promise.resolve();
      },
    });

    expect(result).toEqual({ nextCursor: null, done: true, complete: true });
    expect(fetchPage.mock.calls[1][0]).toEqual({ cursor: "c1" });
    expect(handled).toHaveLength(UNIPILE_MAX_LIMIT + 3);
  });

  it("advances by offset for a provider that paginates by offset", async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce(page(UNIPILE_MAX_LIMIT)).mockResolvedValueOnce(page(2));

    const result = await paginateStep({
      startCursor: null,
      limit: UNIPILE_MAX_LIMIT,
      fetchPage,
      handleItem: () => Promise.resolve(),
    });

    expect(fetchPage.mock.calls[1][0]).toEqual({ offset: UNIPILE_MAX_LIMIT });
    expect(result).toEqual({ nextCursor: null, done: true, complete: true });
  });

  it("stops cleanly when a cursor-only provider rejects the offset probe", async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce(page(UNIPILE_MAX_LIMIT))
      .mockRejectedValueOnce(cursorPaginationError());

    const result = await paginateStep({
      startCursor: null,
      limit: UNIPILE_MAX_LIMIT,
      fetchPage,
      handleItem: () => Promise.resolve(),
    });

    expect(result).toEqual({ nextCursor: null, done: true, complete: false });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("also stops cleanly when the email list refuses the offset probe in its own words", async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce(page(UNIPILE_EMAIL_MAX_LIMIT))
      .mockRejectedValueOnce(
        new UnipileRequestError(
          400,
          "api/invalid_parameters",
          '{"object":"Error","status":400,"type":"api/invalid_parameters","title":"The given parameters in the query or body does not respect the required shape.","detail":"Offset is not supported by this method. Please use cursor instead.","req_id":"req-5c60"}',
        ),
      );

    const result = await paginateStep({
      startCursor: null,
      limit: UNIPILE_EMAIL_MAX_LIMIT,
      fetchPage,
      handleItem: () => Promise.resolve(),
    });

    expect(fetchPage.mock.calls[1][0]).toEqual({ offset: UNIPILE_EMAIL_MAX_LIMIT });
    expect(result).toEqual({ nextCursor: null, done: true, complete: false });
  });

  it("keeps the first page when telegram refuses the offset probe", async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce(page(UNIPILE_MAX_LIMIT))
      .mockRejectedValueOnce(
        new UnipileRequestError(
          400,
          "provider/invalid_parameters",
          '{"object":"Error","status":400,"type":"provider/invalid_parameters","title":"Invalid parameters","detail":"Offset-based pagination is not supported by telegram.","req_id":"req-uq"}',
        ),
      );
    const handled: unknown[] = [];

    const result = await paginateStep({
      startCursor: null,
      limit: UNIPILE_MAX_LIMIT,
      fetchPage,
      handleItem: (item) => {
        handled.push(item);

        return Promise.resolve();
      },
    });

    expect(fetchPage.mock.calls[1][0]).toEqual({ offset: UNIPILE_MAX_LIMIT });
    expect(result).toEqual({ nextCursor: null, done: true, complete: false });
    expect(handled).toHaveLength(UNIPILE_MAX_LIMIT);
  });

  it("still surfaces an unrelated bad-request failure", async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce(page(UNIPILE_MAX_LIMIT))
      .mockRejectedValueOnce(
        new UnipileRequestError(400, "provider/invalid_parameters", '{"detail":"Unknown field."}'),
      );

    await expect(
      paginateStep({
        startCursor: null,
        limit: UNIPILE_MAX_LIMIT,
        fetchPage,
        handleItem: () => Promise.resolve(),
      }),
    ).rejects.toBeInstanceOf(UnipileRequestError);
  });
});
