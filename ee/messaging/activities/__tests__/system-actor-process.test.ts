import { describe, expect, it } from "vitest";

import { PROVIDER_AVATAR_ACTOR, TRASH_SYSTEM_ACTOR } from "@/features/records/record-system-actor";

import { systemActorProcess } from "../system-actor-process";

describe("system actor process", () => {
  it.each([
    [PROVIDER_AVATAR_ACTOR, "messaging"],
    [TRASH_SYSTEM_ACTOR, "trash"],
    ["system:synthetic-seed", "other"],
    [null, "other"],
  ])("names %s as %s", (actorId, process) => {
    expect(systemActorProcess(actorId)).toBe(process);
  });
});
