import { describe, expect, it } from "vitest";

import { assignAt, errorAt, pathTokens, valueAt } from "../form-state";

describe("pathTokens", () => {
  it.each([
    ["name", ["name"]],
    ["rows[0].path", ["rows", "0", "path"]],
    ["choices.options.0.color", ["choices", "options", "0", "color"]],
    ["$.rows[2]", ["rows", "2"]],
    ["", []],
  ])("reads %j", (id, tokens) => {
    expect(pathTokens(id)).toEqual(tokens);
  });
});

describe("valueAt", () => {
  const form = { name: "Ada", note: null, items: [{ amount: 3 }] };

  it("reads a value at any depth", () => {
    expect(valueAt(form, "name")).toBe("Ada");
    expect(valueAt(form, "note")).toBeNull();
    expect(valueAt(form, "items")).toBe(form.items);
    expect(valueAt(form, "items[0].amount")).toBe(3);
  });

  it("answers undefined where the way ends", () => {
    expect(valueAt(form, "items[4].amount")).toBeUndefined();
    expect(valueAt(form, "note.text")).toBeUndefined();
    expect(valueAt(form, "name.first")).toBeUndefined();
  });
});

describe("errorAt", () => {
  const error = {
    errors: ["Form"],
    properties: {
      name: { errors: ["Required"] },
      rows: { errors: [], items: [undefined, { errors: ["Row"], properties: { path: { errors: ["Path"] } } }] },
    },
  };

  it("reads the messages of the tree without looking at the form", () => {
    expect(errorAt(error, "name")).toEqual(["Required"]);
    expect(errorAt(error, "rows")).toEqual([]);
    expect(errorAt(error, "rows[1]")).toEqual(["Row"]);
    expect(errorAt(error, "rows[1].path")).toEqual(["Path"]);
  });

  it("answers undefined where the tree has no node", () => {
    expect(errorAt(undefined, "name")).toBeUndefined();
    expect(errorAt(error, "rows[0].path")).toBeUndefined();
    expect(errorAt(error, "rows[7]")).toBeUndefined();
    expect(errorAt(error, "email.first")).toBeUndefined();
  });
});

describe("assignAt", () => {
  it("writes a value and answers what stood there before", () => {
    const form: { items: { amount?: number }[] } = { items: [{ amount: 3 }, {}] };

    expect(assignAt(form, "items[0].amount", 4)).toEqual({ previousValue: 3 });
    expect(assignAt(form, "items[1].amount", 5)).toEqual({ previousValue: undefined });
    expect(form).toEqual({ items: [{ amount: 4 }, { amount: 5 }] });
  });

  it("writes nothing where the way does not exist", () => {
    const form = { name: "Ada" };

    expect(assignAt(form, "address.city", "Berlin")).toBeUndefined();
    expect(assignAt(form, "name.first", "Ada")).toBeUndefined();
    expect(assignAt(form, "", "Ada")).toBeUndefined();
    expect(form).toEqual({ name: "Ada" });
  });
});
