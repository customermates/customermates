import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { type InputCheck, containerGetters, inputCheckFindings, interactorInputChecks } from "../input-checks";

const checkOf = (method: string) =>
  interactorInputChecks("order.interactor.ts", `export class OrderInteractor {\n  ${method}\n}`).get("OrderInteractor");

describe("how an interactor checks its input", () => {
  it("reads it from the decorators and the parameters of invoke", () => {
    expect(checkOf("@Validate(Schema) @ValidateOutput(Result) async invoke(data: Data) {}")).toBe("returned");
    expect(checkOf("@Write({ schema: Schema }) async invoke(data: Data) {}")).toBe("returned");
    expect(checkOf("@Enforce(Schema) async invoke(data: Data) {}")).toBe("thrown");
    expect(checkOf("async invoke(data: Data) {}")).toBe("missing");
    expect(checkOf("async invoke() {}")).toBe("noInput");
  });

  it("counts a check on the method that invoke hands the input to", () => {
    expect(
      checkOf("async invoke(data: Data) { return this.checked(data); }\n  @Validate(Schema) checked(data: Data) {}"),
    ).toBe("returned");
  });

  it("does not take the check of the output for the check of the input", () => {
    expect(checkOf("@ValidateOutput(Result) async invoke(data: Data) {}")).toBe("missing");
  });
});

describe("the getters of a container", () => {
  it("are its exported functions, with parameters and bodies of every shape", () => {
    const getters = containerGetters(
      "core/di.ts",
      [
        "export const getA = () => new AInteractor(getRepo());",
        "export const getB = (admission: Admission = new Group([])) => new BInteractor(admission);",
        "export const getC = () => { return new CInteractor(); };",
        "export function getD() { return new DInteractor(); }",
        "const getHidden = () => new HiddenInteractor();",
      ].join("\n"),
    );
    expect(Object.fromEntries(getters)).toEqual({
      getA: ["AInteractor"],
      getB: ["Group", "BInteractor"],
      getC: ["CInteractor"],
      getD: ["DInteractor"],
    });
  });
});

describe("a request that calls an interactor", () => {
  const checks = new Map<string, InputCheck>([
    ["getGoodInteractor", "returned"],
    ["getThrowingInteractor", "thrown"],
    ["getUncheckedInteractor", "missing"],
  ]);
  const text = "getGoodInteractor().invoke(a); getThrowingInteractor().invoke(b); getUncheckedInteractor().invoke(c);";

  it("must not call one that throws on a wrong input", () => {
    expect(problemsOf(inputCheckFindings("route.ts", checks, {}, text))).toEqual([
      "route.ts calls getThrowingInteractor, whose interactor throws on a wrong input, use @Validate",
    ]);
  });

  it("must not call one without a check where that is asked for", () => {
    expect(problemsOf(inputCheckFindings("orders.tools.ts", checks, { refuseMissing: true }, text))).toEqual([
      "orders.tools.ts calls getThrowingInteractor, whose interactor throws on a wrong input, use @Validate",
      "orders.tools.ts calls getUncheckedInteractor, whose interactor does not check its input",
    ]);
  });
});
