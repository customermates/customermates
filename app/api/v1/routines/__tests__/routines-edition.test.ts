import type * as EnvModule from "@/env";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { StructuredErrorResponseSchema } from "@/core/api/structured-interactor-handler";
import { CustomErrorCode } from "@/core/validation/validation.types";

const state = vi.hoisted(() => ({ appMode: "self-hosted", invoke: vi.fn() }));

vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    env: {
      ...actual.env,
      get APP_MODE() {
        return state.appMode;
      },
    },
  };
});
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn().mockResolvedValue(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));
vi.mock("@/core/di", () => {
  const interactor = () => ({ invoke: state.invoke });
  return {
    getGetRoutinesApiInteractor: interactor,
    getGetRoutineByIdInteractor: interactor,
    getGetRoutineRunsInteractor: interactor,
    getUpsertRoutineInteractor: interactor,
    getPauseRoutineInteractor: interactor,
    getRunRoutineNowInteractor: interactor,
    getDeleteRoutineInteractor: interactor,
  };
});

import { POST as create } from "../create/route";
import { POST as remove } from "../delete/route";
import { POST as list } from "../list/route";
import { POST as pause } from "../pause/route";
import { POST as read } from "../read/route";
import { POST as resume } from "../resume/route";
import { POST as run } from "../run/route";
import { POST as runs } from "../runs/route";
import { POST as update } from "../update/route";

const ROUTES = { create, delete: remove, list, pause, read, resume, run, runs, update };

function request(path: string) {
  return new NextRequest(`http://localhost:4105/api/v1/routines/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": "test-transport-only" },
    body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }),
  });
}

beforeEach(() => {
  state.invoke.mockReset();
  state.invoke.mockResolvedValue({ ok: true, data: { done: true } });
});

describe("routines over REST on a self-hosted instance", () => {
  it.each(Object.entries(ROUTES))(
    "refuses %s with 404, as routines run on Customermates Cloud only",
    async (path, handler) => {
      state.appMode = "self-hosted";

      const response = await handler(request(path));

      expect(response.status).toBe(404);
      const body = StructuredErrorResponseSchema.parse(await response.json());
      expect(body.error.issues[0]).toMatchObject({ customCode: CustomErrorCode.routinesCloudOnly });
      expect(state.invoke).not.toHaveBeenCalled();
    },
  );

  it("serves routines on Customermates Cloud", async () => {
    state.appMode = "cloud";

    const response = await list(request("list"));

    expect(response.status).toBe(200);
    expect(state.invoke).toHaveBeenCalledOnce();
  });
});
