import { describe, expect, it } from "vitest";

import { droppedPromises } from "../dropped-promises";
import { problemsOf } from "../finding";

const droppedIn = (text: string) => problemsOf(droppedPromises("part.tsx", text));

describe("a promise that nobody waits for", () => {
  it.each([
    ["in a handler of a part", "const a = <Button onClick={() => void save()} />;", "onClick: void save()"],
    ["in a handler of an entry", "const a = { onSelect: () => void choose() };", "onSelect: void choose()"],
    ["in a handler with quotes", 'const a = { "onSelect": () => void choose() };', "onSelect: void choose()"],
    [
      "in a handler, even with a catch of its own",
      "const a = <Button onClick={() => void save().catch(show)} />;",
      "onClick: void save().catch(show)",
    ],
    ["in a function with a name", "function handleSubmit() { void submit(); }", "void submit()"],
    ["in an effect", "useEffect(() => { void load(); }, []);", "void load()"],
    [
      "whose catch is not the last step",
      "useEffect(() => { void load()\n.catch(ignore)\n.then(show); }, []);",
      "void load() .catch(ignore) .then(show)",
    ],
    ["in the handler of a loading part", "const a = <img onError={() => void next()} />;", "void next()"],
  ])("is found %s", (_where, text, problem) => {
    expect(droppedIn(text)).toEqual([`part.tsx:1 ${problem}`]);
  });

  it("is fine through runUserAction, and in the background when its last step is a catch", () => {
    expect(
      droppedIn(`
        const action = <Button onClick={() => runUserAction(() => save())} />;
        const media = <audio onError={() => { void classify().catch(reportApplicationError); }} />;
        useEffect(() => { void load().then(show).catch(reportApplicationError); }, []);
      `),
    ).toEqual([]);
  });
});
