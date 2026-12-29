import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
  visibility: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("next/navigation", () => ({ notFound: state.notFound }));
vi.mock("@/core/di", () => ({
  getGetOperatorConsoleVisibilityInteractor: () => ({ invoke: state.visibility }),
}));
import OperatorLayout from "../layout";

beforeEach(() => {
  state.notFound.mockClear();
  state.visibility.mockClear();
  state.visibility.mockResolvedValue(true);
});

describe("OperatorLayout access boundary", () => {
  it("returns Next's 404 without rendering the operator shell for an ordinary user", async () => {
    state.visibility.mockResolvedValue(false);

    await expect(OperatorLayout({ children: "operator content" })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");

    expect(state.visibility).toHaveBeenCalledOnce();
    expect(state.notFound).toHaveBeenCalledOnce();
  });

  it("renders operator content in the frame of the workspace after the persisted access check passes", async () => {
    await expect(OperatorLayout({ children: "operator content" })).resolves.toBe("operator content");

    expect(state.visibility).toHaveBeenCalledOnce();
    expect(state.notFound).not.toHaveBeenCalled();
  });
});
