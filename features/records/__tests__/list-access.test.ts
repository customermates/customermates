import type { Action } from "@/generated/prisma";
import type { AccessState } from "../list-access";

import { describe, expect, it } from "vitest";

import { listAccess, widensAccessBeyondRole } from "../list-access";

const FULL: Action[] = ["create", "readAll", "update", "delete"];

function state(
  lists: Record<string, string | null>,
  grants: Array<[role: string, list: string, actions: Action[]]>,
  { archived = [], missing = [] }: { archived?: string[]; missing?: string[] } = {},
): AccessState {
  const parents = Object.entries(lists).filter((entry): entry is [string, string] => entry[1] !== null);
  return {
    model: {
      types: Object.entries(lists).map(([id, parent]) => ({
        id,
        parentRelationshipId: parent && `${id}>${parent}`,
      })),
      relationships: parents
        .map(([id, parent]) => ({
          id: `${id}>${parent}`,
          sourceTypeId: id,
          targetTypeId: parent,
          archived: archived.includes(id),
        }))
        .filter((relation) => !missing.includes(relation.sourceTypeId)),
    } as unknown as AccessState["model"],
    grants: grants.map(([roleId, typeId, actions]) => ({ roleId, typeId, actions })),
  };
}

describe("access of a role to a list", () => {
  it("comes from the topmost parent, where a change of the list needs a change of the parent", () => {
    const { allows } = listAccess(
      state({ team: null, person: "team", salary: "person" }, [
        ["editor", "team", ["readAll", "update"]],
        ["reader", "team", ["readOwn"]],
        ["old", "salary", FULL],
      ]),
    );
    expect(FULL.map((action) => allows("editor", "salary", action))).toEqual([true, true, true, true]);
    expect(FULL.map((action) => allows("reader", "salary", action))).toEqual([false, false, false, false]);
    expect(allows("reader", "salary", "readOwn")).toBe(true);
    expect(FULL.some((action) => allows("old", "salary", action))).toBe(false);
  });

  it("does not fall back to the grants of the list when the parent relationship is in Trash or missing", () => {
    const lists = { person: null, salary: "person" };
    const grants: Parameters<typeof state>[1] = [
      ["old", "salary", FULL],
      ["reader", "person", ["readAll"]],
    ];
    const trashed = listAccess(state(lists, grants, { archived: ["salary"] }));
    expect(trashed.allows("old", "salary", "readAll")).toBe(false);
    expect(trashed.allows("reader", "salary", "readAll")).toBe(true);
    const missing = listAccess(state(lists, grants, { missing: ["salary"] }));
    expect(missing.allows("old", "salary", "readAll")).toBe(false);
    expect(missing.allows("reader", "salary", "readAll")).toBe(false);
  });

  it("ends for parents that point at each other", () => {
    const circle = listAccess(state({ person: "salary", salary: "person" }, [["old", "salary", FULL]]));
    expect(circle.allows("old", "salary", "readAll")).toBe(false);
    expect(circle.parentPath("salary")).toContain("salary>person");
  });
});

describe("a change that widens access beyond the role of the caller", () => {
  const separate = { person: null, project: null, salary: null };
  const below = { ...separate, salary: "person" };

  it("is one that gives any role an action the caller lacks before or after it", () => {
    const callerOnPerson: Parameters<typeof state>[1] = [["caller", "person", FULL]];
    expect(widensAccessBeyondRole(state(separate, callerOnPerson), state(below, callerOnPerson), "caller")).toBe(true);
    const dormant: Parameters<typeof state>[1] = [...callerOnPerson, ["reader", "salary", ["readAll"]]];
    expect(widensAccessBeyondRole(state(below, dormant), state(separate, dormant), "caller")).toBe(true);
    const both: Parameters<typeof state>[1] = [...dormant, ["caller", "salary", FULL]];
    expect(widensAccessBeyondRole(state(separate, both), state(below, both), "caller")).toBe(false);
    expect(widensAccessBeyondRole(state(below, both), state(separate, both), "caller")).toBe(false);
  });

  it("is a delete gained through a parent the caller may only change", () => {
    const grants: Parameters<typeof state>[1] = [
      ["caller", "person", FULL],
      ["caller", "salary", ["create", "readAll", "update"]],
    ];
    expect(widensAccessBeyondRole(state(separate, grants), state(below, grants), "caller")).toBe(true);
  });

  it("is a parent higher up that changes what lies below a chain", () => {
    const chain = { team: null, other: null, person: "team", salary: "person" };
    const grants: Parameters<typeof state>[1] = [["caller", "other", FULL]];
    expect(widensAccessBeyondRole(state(chain, grants), state({ ...chain, person: "other" }, grants), "caller")).toBe(
      true,
    );
  });

  it("is own records counted by another parent, unless the caller reads all of them", () => {
    const own = (action: Action): Parameters<typeof state>[1] => [
      ["caller", "person", [action]],
      ["caller", "salary", [action]],
      ["reader", "person", ["readOwn"]],
      ["reader", "salary", ["readOwn"]],
    ];
    const move = (action: Action) =>
      widensAccessBeyondRole(state(separate, own(action)), state(below, own(action)), "caller");
    expect(move("readOwn")).toBe(true);
    expect(move("readAll")).toBe(false);
  });

  it("is more records to read for a role that may change what it reads, if the caller may not change them", () => {
    const grants = (caller: Action[], reads: Action): Parameters<typeof state>[1] => [
      ["caller", "salary", caller],
      ["editor", "salary", [reads, "update"]],
    ];
    const open = (caller: Action[]) =>
      widensAccessBeyondRole(
        state(separate, grants(caller, "readOwn")),
        state(separate, grants(caller, "readAll")),
        "caller",
      );
    expect(open(["readAll"])).toBe(true);
    expect(open(["readAll", "update"])).toBe(false);
  });

  it("is a grant on the list itself while the caller holds it only through the parent, or not at all", () => {
    const parentOnly: Parameters<typeof state>[1] = [["caller", "person", FULL]];
    const asleep: Parameters<typeof state>[1] = [["caller", "salary", FULL]];
    for (const grants of [parentOnly, asleep]) {
      expect(
        widensAccessBeyondRole(
          state(below, grants),
          state(below, [...grants, ["reader", "salary", ["readAll"]]]),
          "caller",
        ),
      ).toBe(true);
    }
    expect(
      widensAccessBeyondRole(
        state(below, parentOnly),
        state(below, [...parentOnly, ["reader", "person", ["readAll"]]]),
        "caller",
      ),
    ).toBe(false);
  });

  it("is never one that only takes access away, concerns a new list or deletes one", () => {
    const grants: Parameters<typeof state>[1] = [
      ["caller", "person", FULL],
      ["reader", "salary", FULL],
    ];
    expect(
      widensAccessBeyondRole(state(separate, grants), state(separate, [["reader", "salary", ["readOwn"]]]), "caller"),
    ).toBe(false);
    expect(
      widensAccessBeyondRole(
        state({ person: null }, [["caller", "person", FULL]]),
        state({ person: null, salary: "person" }, grants),
        "caller",
      ),
    ).toBe(false);
    expect(widensAccessBeyondRole(state(below, grants), state({ person: null }, grants), "caller")).toBe(false);
  });
});
