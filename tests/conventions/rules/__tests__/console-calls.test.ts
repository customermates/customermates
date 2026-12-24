import { describe, expect, it } from "vitest";

import { consoleCalls } from "../console-calls";

const callsIn = (text: string, file = "probe.ts") =>
  consoleCalls(file, text).map(({ method, line }) => `${line} ${method}`);

describe("the calls of the console in a file", () => {
  it("are found with their line, directly, through the global object and handed on", () => {
    expect(
      callsIn(
        [
          'console.warn("direct");',
          'globalThis.console["error"]("qualified");',
          'console.log.call(console, "handed on");',
          "const warning = (window.console.warn);",
          "(console as Console)[method](value);",
          'console!.info("certain");',
        ].join("\n"),
      ),
    ).toEqual(["1 warn", "2 error", "3 log", "4 warn", "5 <dynamic>", "6 info"]);
  });

  it.each([
    ["an escaped name", String.raw`\u0063onsole.warn("text");`, "1 warn"],
    ["an escaped name in braces", String.raw`\u{63}onsole.warn("text");`, "1 warn"],
    ["an escaped string", String.raw`globalThis['\x63onsole'].error("text");`, "1 error"],
    ["an escaped string of another kind", String.raw`window['\u0063onsole'].warn("text");`, "1 warn"],
    ["a template", 'self[`console`].warn("text");', "1 warn"],
    ["an escaped template", "globalThis[`" + String.raw`\x63onsole` + '`].warn("text");', "1 warn"],
    ["an escaped property", String.raw`globalThis.\u0063onsole.error("text");`, "1 error"],
    ["an escaped global object", String.raw`\u0067lobalThis.\u0063onsole.error("text");`, "1 error"],
    ["the middle of a template", "const title = `text${" + String.raw`\u0063onsole.warn("text")` + "}`;", "1 warn"],
  ])("are found behind %s", (_what, text, call) => {
    expect(callsIn(text)).toEqual([call]);
  });

  it("are found in a component", () => {
    expect(callsIn("const view = <button onClick={() => console.warn('text')}>text</button>;", "probe.tsx")).toEqual([
      "1 warn",
    ]);
  });

  it.each([
    ["a comment", '// console.warn("text");'],
    ["a string", 'const title = "console";'],
    ["a backslash without the console", String.raw`const expression = /\d/;`],
    ["another object of the same name", 'game.console.log("text"); myconsole.log("text");'],
  ])("are not seen in %s", (_what, text) => {
    expect(callsIn(text)).toEqual([]);
  });
});
