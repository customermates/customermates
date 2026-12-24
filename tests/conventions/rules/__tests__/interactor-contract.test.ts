import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { interactorDecoratorFindings, interactorEntryFindings, thrownFailureFindings } from "../interactor-contract";

const FILE = "features/example/example.interactor.ts";
const ENTRY = ["SystemInteractor", "SessionInteractor"];

const entry = (text: string) => problemsOf(interactorEntryFindings(FILE, ENTRY, text));
const decorators = (text: string) => problemsOf(interactorDecoratorFindings(FILE, text));
const thrown = (text: string) =>
  problemsOf(thrownFailureFindings(FILE, { entryDecorators: ENTRY, helpers: ["unwindFailure"] }, text));

describe("who may call an interactor", () => {
  it("stands on the class exactly once, next to one method invoke", () => {
    expect(entry("@SystemInteractor\nclass SendInteractor { invoke() {} }")).toEqual([]);
    expect(entry("@Other\n@SessionInteractor(OWNER)\nclass ReadInteractor { invoke() {} read() {} }")).toEqual([]);
    expect(entry("class OpenInteractor { invoke() {} }")).toEqual([
      `${FILE}:1 OpenInteractor needs exactly one of @SystemInteractor, @SessionInteractor`,
    ]);
    expect(entry("@SystemInteractor\n@SessionInteractor()\nclass BothInteractor { send() {} }")).toEqual([
      `${FILE}:3 BothInteractor needs exactly one of @SystemInteractor, @SessionInteractor`,
      `${FILE}:3 BothInteractor needs exactly one method invoke`,
    ]);
  });

  it("is not asked of a base class or of another kind of class", () => {
    expect(entry("export abstract class BaseInteractor { abstract invoke(): void }")).toEqual([]);
    expect(entry("class Mailer { send() {} }")).toEqual([]);
  });
});

describe("the decorators of a method", () => {
  const method = (...names: string[]) =>
    decorators(`class SaveInteractor {\n${names.map((name) => `@${name}(Schema)`).join(" ")} invoke() {} }`);

  it("check the output inside the transaction", () => {
    expect(method("Validate", "Transaction", "ValidateOutput")).toEqual([]);
    expect(method("ValidateOutput")).toEqual([]);
    expect(method("ValidateOutput", "Transaction")).toEqual([
      `${FILE}:2 SaveInteractor.invoke checks its output after the transaction, put @Transaction above @ValidateOutput`,
    ]);
  });

  it("answer a wrong input either with a result or with an error, never both", () => {
    expect(method("Enforce", "ValidateOutput")).toEqual([]);
    expect(method("Validate", "Enforce")).toEqual([
      `${FILE}:2 SaveInteractor.invoke carries both @Validate and @Enforce`,
    ]);
  });

  it.each([
    ["class SaveThing", "SaveThing"],
    ["abstract class BaseInteractor", "BaseInteractor"],
    ["const make = () => class", "class"],
  ])("are read in %s too", (start, name) => {
    expect(decorators(`${start} {\n@Validate(Schema) @Enforce(Schema) save() {} }`)).toEqual([
      `${FILE}:2 ${name}.save carries both @Validate and @Enforce`,
    ]);
  });
});

describe("a failure that callers expect", () => {
  const inClass = (body: string) => thrown(`@SystemInteractor\nclass SendInteractor { invoke(error) {\n${body} } }`);
  const inHelper = (body: string) =>
    thrown(`@SystemInteractor\nclass SendInteractor { invoke() {} }\nfunction help(failure) {\n${body} }`);
  const found = (line: number) => [`${FILE}:${line} throws a failure, return it as a result`];

  it("is returned by the class, which throws only what must never happen or what it caught", () => {
    expect(inClass('throw new Error("no such state");')).toEqual([]);
    expect(inClass("try { send(); } catch (error) { if (final) throw error; }")).toEqual([]);
    expect(inClass("try { send(); } catch (failure) { try { undo(); } catch { throw failure; } }")).toEqual([]);
    expect(inClass('throw new RefusedError("no");')).toEqual(found(3));
    expect(inClass("throw error;")).toEqual(found(3));
    expect(inClass('throw unwindFailure("refused");')).toEqual(found(3));
  });

  it("may be thrown by a helper of the file that only passes it on", () => {
    expect(inHelper("throw failure;")).toEqual([]);
    expect(inHelper('throw unwindFailure("refused");')).toEqual([]);
    expect(inHelper('throw new RefusedError("no");')).toEqual(found(4));
    expect(inHelper("throw refused;")).toEqual(found(4));
  });

  it("is returned by every class with such a decorator, whatever its name and wherever it stands", () => {
    const body = "{ invoke(error) { throw error; } }";
    expect(thrown(`@SystemInteractor\nclass SaveThing ${body}`)).toEqual(found(2));
    expect(thrown(`function make() {\n@SystemInteractor class SaveThing ${body}\nreturn SaveThing; }`)).toEqual(
      found(2),
    );
    expect(thrown(`class Things {\nmake() { @SystemInteractor class SaveThing ${body} } }`)).toEqual(found(2));
  });

  it("is not looked for in a file whose classes answer in another way", () => {
    expect(thrown('@Other\nclass SendInteractor { invoke() { throw new RefusedError("no"); } }')).toEqual([]);
  });
});
