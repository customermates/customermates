import { describe, it, expect } from "vitest";
import { z } from "zod";

import type { RootStore } from "@/core/stores/root.store";

import { BaseFormStore } from "../base-form.store";

class TestStore<T extends object> extends BaseFormStore<T> {}

const stubRootStore = {} as unknown as RootStore;

describe("BaseFormStore.onChange", () => {
  it("sets a top-level property", () => {
    const store = new TestStore(stubRootStore, { name: "" });
    store.onChange("name", "Acme");
    expect(store.form.name).toBe("Acme");
  });

  it("sets a nested array+property path like 'filters[2].value'", () => {
    const store = new TestStore(stubRootStore, {
      filters: [{ field: "a" }, { field: "b" }, { field: "c", operator: "contains" }],
    });
    store.onChange("filters[2].value", "hello");
    expect(store.form.filters[2]).toEqual({ field: "c", operator: "contains", value: "hello" });
  });

  it("creates the leaf property when it doesn't exist (the original typing bug)", () => {
    const store = new TestStore<{ filters: Array<Record<string, string>> }>(stubRootStore, {
      filters: [{ field: "emails", operator: "contains" }],
    });
    expect("value" in store.form.filters[0]).toBe(false);

    store.onChange("filters[0].value", "x");
    expect(store.form.filters[0].value).toBe("x");
  });

  it("flips hasUnsavedChanges from false to true after an edit", () => {
    const store = new TestStore(stubRootStore, { name: "" });
    expect(store.hasUnsavedChanges).toBe(false);
    store.onChange("name", "Acme");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it("returns to clean after onInitOrRefresh re-syncs savedState", () => {
    const store = new TestStore(stubRootStore, { name: "" });
    store.onChange("name", "Acme");
    expect(store.hasUnsavedChanges).toBe(true);

    store.onInitOrRefresh({ name: "Acme" });
    expect(store.hasUnsavedChanges).toBe(false);
  });

  it("does nothing when the parent path doesn't exist", () => {
    const store = new TestStore<{ a: { b?: string } }>(stubRootStore, { a: {} });
    store.onChange("zzz.does.not.exist", "x");
    expect(store.form).toEqual({ a: {} });
  });
});

describe("BaseFormStore.getError", () => {
  function storeWithErrorsAt<T extends object>(form: T, ...paths: (string | number)[][]) {
    const store = new TestStore<T>(stubRootStore, form);
    const issues = paths.map((path) => ({ code: "custom" as const, input: undefined, message: path.join("/"), path }));
    store.error = z.treeifyError(new z.ZodError(issues)) as typeof store.error;
    return store;
  }

  it("finds the error of a field the form holds no key for yet", () => {
    const store = storeWithErrorsAt<{ name: string; email?: string }>({ name: "Ada" }, ["email"]);

    expect(store.getError("email")).toEqual(["email"]);
    expect(store.getError("name")).toBeUndefined();
  });

  it("finds the error of a missing key inside a list entry", () => {
    const store = storeWithErrorsAt<{ rows: { path?: string }[] }>({ rows: [{ path: "a" }, {}] }, ["rows", 1, "path"]);

    expect(store.getError("rows[1].path")).toEqual(["rows/1/path"]);
    expect(store.getError("rows[0].path")).toBeUndefined();
  });

  it("finds the error of a list entry the form does not hold", () => {
    const store = storeWithErrorsAt<{ recipients: string[] }>({ recipients: [] }, ["recipients", 0]);

    expect(store.getError("recipients[0]")).toEqual(["recipients/0"]);
  });

  it("finds the error of a value under a field id", () => {
    const fieldId = "0b8f6c1e-7d52-4c1b-9a35-2f7f0c5a9d11";
    const store = storeWithErrorsAt<{ values: Record<string, string> }>({ values: {} }, ["values", fieldId]);

    expect(store.getError(`values.${fieldId}`)).toEqual([`values/${fieldId}`]);
  });
});

describe("BaseFormStore error state", () => {
  function storeWithFirstNameError() {
    const store = new TestStore(stubRootStore, { firstName: "Max", lastName: "Muster" });
    store.onChange("firstName", "");
    store.error = { errors: [], properties: { firstName: { errors: ["Required"] } } };
    return store;
  }

  it("clears the error on reset", () => {
    const store = storeWithFirstNameError();
    expect(store.getError("firstName")).toEqual(["Required"]);

    store.resetForm();

    expect(store.form.firstName).toBe("Max");
    expect(store.getError("firstName")).toBeUndefined();
  });

  it("clears the error when an edit brings the form back to its saved state", () => {
    const store = storeWithFirstNameError();

    store.onChange("firstName", "Max");

    expect(store.hasUnsavedChanges).toBe(false);
    expect(store.getError("firstName")).toBeUndefined();
  });

  it("keeps the error while the form still differs from its saved state", () => {
    const store = storeWithFirstNameError();

    store.onChange("lastName", "Mustermann");

    expect(store.getError("firstName")).toEqual(["Required"]);
  });
});
