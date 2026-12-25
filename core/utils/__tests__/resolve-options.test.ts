import { describe, expect, it, vi } from "vitest";

import type { InteractorOutcome } from "@/core/validation/validation.utils";

import { createZodError } from "@/core/validation/validation.utils";
import { resolveOptions } from "../resolve-options";

vi.mock("next/headers", () => ({ headers: vi.fn(() => Promise.resolve(new Headers())) }));

type Calendar = { id: string; name: string; secret: string };

const uuid = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, "0")}`;
const toOption = ({ id, name }: Calendar) => ({ id, name });

describe("resolveOptions", () => {
  it("reads each id once and answers with what the option needs", async () => {
    const read = vi.fn(
      (id: string): Promise<InteractorOutcome<Calendar>> =>
        Promise.resolve({ ok: true, data: { id, name: "Team", secret: "stays on the server" } }),
    );

    expect(await resolveOptions([uuid(1), uuid(2), uuid(1)], read, toOption)).toEqual({
      ok: true,
      data: [
        { id: uuid(1), name: "Team" },
        { id: uuid(2), name: "Team" },
      ],
    });
    expect(read.mock.calls).toEqual([[uuid(1)], [uuid(2)]]);
  });

  it("leaves out what is gone or not for this person", async () => {
    const read = (id: string): Promise<InteractorOutcome<Calendar>> =>
      Promise.resolve(
        id === uuid(1)
          ? { ok: false, error: createZodError("Not found") }
          : { ok: true, data: { id, name: "Team", secret: "" } },
      );

    expect(await resolveOptions([uuid(1), uuid(2)], read, toOption)).toEqual({
      ok: true,
      data: [{ id: uuid(2), name: "Team" }],
    });
  });

  it("reads nothing for what is no id, nor for more than a hundred", async () => {
    const read = vi.fn();
    const many = Array.from({ length: 101 }, (_, index) => uuid(index));

    await expect(resolveOptions(["team"], read, toOption)).rejects.toThrow();
    await expect(resolveOptions(many, read, toOption)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });
});
