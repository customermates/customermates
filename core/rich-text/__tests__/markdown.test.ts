import { describe, it, expect } from "vitest";

import {
  hasMarkdownBlockStructure,
  parseMarkdownToJSON,
  sameApartFromBlanks,
  serializeJSONToMarkdown,
} from "../markdown";

const roundTrip = (markdown: string) => serializeJSONToMarkdown(parseMarkdownToJSON(markdown));

describe("editor markdown round-trip", () => {
  it("round-trips an image", () => {
    const md = "Before ![alt text](https://example.com/x.png) after";

    expect(roundTrip(md)).toBe(md);
  });

  it("round-trips a GFM table, preserving inline marks in cells", () => {
    const md = "| Name | Role |\n| --- | --- |\n| Ada | **CTO** |\n| Bo | Eng |";

    expect(roundTrip(md)).toBe(md);
  });

  it("round-trips an image inside a table cell", () => {
    const md = "| Pic | Note |\n| --- | --- |\n| ![a](http://x/y.png) | hi |";

    expect(roundTrip(md)).toBe(md);
  });

  it("still round-trips supported non-table markdown", () => {
    const md = "# Hello\n\n**bold** and *italic*";

    expect(roundTrip(md)).toBe(md);
  });

  it("round-trips all supported heading levels and links", () => {
    const md = "# Company\n\n## Product\n\n### Positioning\n\n[Read the source](https://example.com/product)";
    const parsed = parseMarkdownToJSON(md) as {
      content?: Array<{ attrs?: { level?: number }; type?: string }>;
    };

    expect(roundTrip(md)).toBe(md);
    expect(parsed.content?.filter((node) => node.type === "heading").map((node) => node.attrs?.level)).toEqual([
      1, 2, 3,
    ]);
  });

  it("round-trips a fenced code block as a code block node and keeps its language", () => {
    const md =
      'Run this:\n\n```ts\nconst greeting = "hi";\n\nconsole.log(`${greeting} **there**`);\n```\n\nThen continue.';
    const parsed = parseMarkdownToJSON(md) as {
      content?: Array<{ attrs?: { language?: string | null }; content?: Array<{ text?: string }>; type?: string }>;
    };
    const codeBlock = parsed.content?.find((node) => node.type === "codeBlock");

    expect(codeBlock?.attrs?.language).toBe("ts");
    expect(codeBlock?.content?.[0]?.text).toBe('const greeting = "hi";\n\nconsole.log(`${greeting} **there**`);');
    expect(roundTrip(md)).toBe(md);
    expect(roundTrip(roundTrip(md))).toBe(md);
  });

  it("round-trips a fenced code block without a language", () => {
    const md = "```\nplain text\n```";

    expect(roundTrip(md)).toBe(md);
  });

  it("flattens rich (block) cell content into a single GFM row without throwing", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Items" }],
                    },
                  ],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "bulletList",
                      content: [
                        {
                          type: "listItem",
                          content: [
                            {
                              type: "paragraph",
                              content: [{ type: "text", text: "one" }],
                            },
                          ],
                        },
                        {
                          type: "listItem",
                          content: [
                            {
                              type: "paragraph",
                              content: [{ type: "text", text: "two" }],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const out = serializeJSONToMarkdown(doc);

    expect(out).toContain("| Items |");
    expect(out).not.toContain("\n- ");
    expect(out).toContain("one");
    expect(out).toContain("two");
  });

  it("keeps a table inside a blockquote, so an MCP append does not destroy it", () => {
    const md = "> | a | b |\n> | --- | --- |\n> | c | d |";

    expect(roundTrip(md)).toBe(md);
    expect(JSON.stringify(parseMarkdownToJSON(roundTrip(md)))).toContain('"table"');
  });

  it("keeps a table inside a list item, so an MCP append does not destroy it", () => {
    const md = "- item\n\n  | a | b |\n  | --- | --- |\n  | c | d |";

    expect(roundTrip(md)).toBe(md);
    expect(JSON.stringify(parseMarkdownToJSON(roundTrip(md)))).toContain('"table"');
  });

  it("does not compound alt-text escapes across repeated saves", () => {
    const md = "![a \\[b\\] c](https://example.com/x.png)";
    const once = roundTrip(md);

    expect(roundTrip(once)).toBe(once);
  });

  it("separates multiple blocks in one cell instead of gluing the words together", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "H" }],
                    },
                  ],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "alpha" }],
                    },
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "beta" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    expect(serializeJSONToMarkdown(doc)).toContain("alpha beta");
    expect(serializeJSONToMarkdown(doc)).not.toContain("alphabeta");
  });

  it("does not promote a headerless table's first data row into a header", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "keep" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const reparsed = JSON.stringify(parseMarkdownToJSON(serializeJSONToMarkdown(doc)));

    expect(reparsed).toContain("keep");
    expect(reparsed).not.toContain(
      '"tableHeader","content":[{"type":"paragraph","content":[{"type":"text","text":"keep"',
    );
  });

  it.each(["a|b", "a\\b", "a\\|b", "back\\slash and | pipe"])("round-trips cell text %j", (text) => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "H" }] }] },
              ],
            },
            {
              type: "tableRow",
              content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }],
            },
          ],
        },
      ],
    };

    const back = JSON.parse(JSON.stringify(parseMarkdownToJSON(serializeJSONToMarkdown(doc))));

    expect(back.content[0].content[1].content[0].content[0].content[0].text).toBe(text);
  });

  it("escapes a backslash in an image src so it cannot terminate the destination early", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "image", attrs: { src: "https://example.com/a\\)b.png", alt: "x", title: null } }],
        },
      ],
    };

    const reparsed = JSON.parse(JSON.stringify(parseMarkdownToJSON(serializeJSONToMarkdown(doc))));

    expect(reparsed.content[0].content[0].type).toBe("image");
    expect(reparsed.content[0].content[0].attrs.src).toContain(")b.png");
  });

  it("keeps an image whose src contains a space instead of degrading it to text", () => {
    const md = "![a](<https://example.com/two words.png>)";
    const reparsed = JSON.stringify(parseMarkdownToJSON(roundTrip(md)));

    expect(reparsed).toContain('"type":"image"');
    expect(reparsed).toContain("two%20words.png");
  });
});

describe("hasMarkdownBlockStructure", () => {
  it.each([
    ["a table", "| a | b |\n| --- | --- |\n| c | d |"],
    ["an image", "![alt](https://example.com/a.png)"],
    ["a heading", "# Title"],
    ["a bullet list", "- one\n- two"],
    ["a task list", "- [ ] one"],
    ["a code block", "```js\nconst a = 1;\n```"],
    ["a blockquote", "> quoted"],
    ["a horizontal rule", "---"],
  ])("reports %s as markdown worth preferring over pasted html", (_label, markdown) => {
    expect(hasMarkdownBlockStructure(parseMarkdownToJSON(markdown))).toBe(true);
  });

  it.each([
    ["plain prose", "just some notes about the account"],
    ["inline marks only", "**bold** and *italic* text"],
    ["a bare link", "see https://example.com/article for details"],
  ])("reports %s as ordinary text so pasted html still wins", (_label, markdown) => {
    expect(hasMarkdownBlockStructure(parseMarkdownToJSON(markdown))).toBe(false);
  });
});

const TASK_LIST_DOC = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Follow-ups:" }] },
    {
      type: "taskList",
      content: [
        {
          type: "taskItem",
          attrs: { checked: true },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Send the quote" }] }],
        },
        {
          type: "taskItem",
          attrs: { checked: false },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Book the demo" }] }],
        },
      ],
    },
  ],
};

const flatten = (node: { text?: string; content?: unknown[] }): string =>
  (node.text ?? "") + ((node.content as Array<{ text?: string; content?: unknown[] }>) ?? []).map(flatten).join(" ");

const topLevelTypes = (markdown: string) =>
  (parseMarkdownToJSON(markdown) as { content: Array<{ type: string }> }).content.map((node) => node.type);

describe("task list markdown", () => {
  it("writes the list marker GFM needs", () => {
    const markdown = serializeJSONToMarkdown(TASK_LIST_DOC);

    expect(markdown).toContain("- [x] Send the quote");
    expect(markdown).toContain("- [ ] Book the demo");
  });

  it("round-trips a task list back to the identical document", () => {
    const back = parseMarkdownToJSON(serializeJSONToMarkdown(TASK_LIST_DOC));

    expect(back).toEqual(TASK_LIST_DOC);
  });

  it("stays stable over a second cycle rather than escaping its own checkboxes", () => {
    const once = serializeJSONToMarkdown(TASK_LIST_DOC);

    expect(roundTrip(once)).toBe(once);
  });

  it.each([
    ["at the end", "- [x] one\n\n- [ ] "],
    ["between two others", "- [x] one\n\n- [x] \n\n- [ ] two"],
    ["on its own", "- [ ] "],
  ])("keeps every checkbox when an item %s is empty", (_place, markdown) => {
    expect(topLevelTypes(markdown)).toEqual(["taskList"]);
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("leaves brackets somebody typed into a bullet list as text", () => {
    expect(topLevelTypes("- \\[ \\]")).toEqual(["bulletList"]);
    expect(roundTrip("- \\[ \\]")).toBe("- \\[ \\]");
  });

  it.each([
    ["numbered", "1. [x]\n2. [ ]\n3. [X]", "[x] [ ] [X]"],
    ["mixed with a bullet", "- bullet\n- [x]", "bullet [x]"],
    ["followed by a bullet list", "- [x] \n\n- bullet", "[x] bullet"],
    ["holding another list", "- [ ]\n  - one\n  - two", "[ ] one two"],
  ])("keeps a checkbox without words as text where the list cannot be a check list: %s", (_list, markdown, words) => {
    const saved = roundTrip(markdown);

    expect(flatten(parseMarkdownToJSON(markdown) as never)).toBe(words);
    expect(flatten(parseMarkdownToJSON(saved) as never)).toBe(words);
    expect(roundTrip(saved)).toBe(saved);
  });

  it("keeps every word when one list mixes a bullet with a checkbox", () => {
    const doc = parseMarkdownToJSON("- bullet\n- [x] task") as { content: Array<{ type: string }> };

    expect(flatten(doc)).toBe("bullet task");
    expect(doc.content.map((node) => node.type)).toEqual(["bulletList"]);
  });

  it("keeps every word when a checkbox appears in an ordered list", () => {
    const doc = parseMarkdownToJSON("1. [x] one\n2. two") as { content: Array<{ type: string }> };

    expect(flatten(doc)).toBe("one two");
    expect(doc.content.map((node) => node.type)).toEqual(["orderedList"]);
  });

  it("keeps both levels when a task list is nested under a task item", () => {
    const doc = parseMarkdownToJSON("- [ ] parent\n  - [x] child");

    expect(flatten(doc as never)).toBe("parent child");
  });

  it("leaves an ordinary bullet list untouched", () => {
    expect(topLevelTypes("- one\n- two")).toEqual(["bulletList"]);
    expect(flatten(parseMarkdownToJSON("- one\n- two") as never)).toBe("one two");
  });

  it("leaves a checkbox item alone when it holds a block a task item cannot contain", () => {
    for (const markdown of [
      "- [x] one\n\n  ```\n  code\n  ```",
      "- [x] one\n\n  ## heading",
      "- [x] one\n\n  > quoted",
    ]) {
      const doc = parseMarkdownToJSON(markdown) as { content: Array<{ type: string }> };

      expect(doc.content.map((node) => node.type)).toEqual(["bulletList"]);
      expect(flatten(doc)).toContain("one");
    }
  });

  it("converts a task item that holds more than one paragraph", () => {
    const doc = parseMarkdownToJSON("- [x] one\n\n  more text") as { content: Array<{ type: string }> };

    expect(doc.content.map((node) => node.type)).toEqual(["taskList"]);
    expect(flatten(doc)).toBe("one more text");
  });
});

const text = (value: string, ...marks: object[]) => ({
  type: "text",
  text: value,
  ...(marks.length ? { marks } : {}),
});
const lineBreak = (...marks: object[]) => ({ type: "hardBreak", ...(marks.length ? { marks } : {}) });
const paragraph = (...content: object[]) => ({ type: "paragraph", content });
const heading = (...content: object[]) => ({ type: "heading", attrs: { level: 2 }, content });
const written = (...content: object[]) => ({ type: "doc", content });
const stored = (document: object) => parseMarkdownToJSON(serializeJSONToMarkdown(document));

const bullets = (...items: string[]) => ({
  type: "bulletList",
  content: items.map((item) => ({ type: "listItem", content: [paragraph(text(item))] })),
});
const numbers = (start: number, ...items: string[]) => ({
  type: "orderedList",
  attrs: { start, type: null },
  content: items.map((item) => ({ type: "listItem", content: [paragraph(text(item))] })),
});
const checks = (...items: Array<[string, boolean]>) => ({
  type: "taskList",
  content: items.map(([item, checked]) => ({ type: "taskItem", attrs: { checked }, content: [paragraph(text(item))] })),
});

describe("two lists in a row", () => {
  const pairs: Array<[string, object, object]> = [
    ["a check list after bullets", bullets("One"), checks(["Two", true], ["Three", false])],
    ["bullets after a check list", checks(["One", true], ["Two", false]), bullets("Three")],
    ["bullets after bullets", bullets("One"), bullets("Two")],
    ["a check list after a check list", checks(["One", true]), checks(["Two", false])],
    ["numbers after numbers", numbers(1, "One", "Two"), numbers(1, "Three")],
    ["a check list after numbers", numbers(1, "One"), checks(["Two", true])],
  ];

  it.each(pairs)("stay two lists: %s", (_case, first, second) => {
    expect(stored(written(first, second))).toEqual(written(first, second));
  });

  it.each(pairs)("stay two lists with an empty line between them: %s", (_case, first, second) => {
    expect(stored(written(first, { type: "paragraph" }, second))).toEqual(written(first, second));
  });

  it("stay two lists inside a list and inside a quote", () => {
    const lists = [bullets("One"), checks(["Two", true])];
    const nested = written(
      { type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("Outer")), ...lists] }] },
      { type: "blockquote", content: lists },
    );

    expect(stored(nested)).toEqual(nested);
  });

  it("stay as they are when there are three, and a list on its own keeps its sign", () => {
    const document = written(
      bullets("One"),
      checks(["Two", true]),
      bullets("Three"),
      paragraph(text("Four")),
      bullets("Five"),
    );

    expect(stored(document)).toEqual(document);
    expect(serializeJSONToMarkdown(document)).toMatch(/^- One\n+\* \[x\] Two\n+- Three\n+Four\n+- Five$/);
  });
});

describe("line break markdown", () => {
  it.each([
    ["at the end of a paragraph", paragraph(text("One"), lineBreak()), "One"],
    ["twice at the end of a paragraph", paragraph(text("One"), lineBreak(), lineBreak()), "One"],
    ["with only a blank after it", paragraph(text("One"), lineBreak(), text(" ")), "One "],
    ["at the end of a heading", heading(text("One"), lineBreak()), "## One"],
  ])("leaves no backslash behind for a break %s", (_place, block, markdown) => {
    expect(serializeJSONToMarkdown(written(block, paragraph(text("Two"))))).toBe(`${markdown}\n\nTwo`);
  });

  it("keeps a break between two words, also beside other breaks", () => {
    const document = written(paragraph(lineBreak(), text("One"), lineBreak(), lineBreak(), text("Two")));

    expect(stored(document)).toEqual(document);
  });

  const looksLikeMarkdown = [
    "- two",
    "-",
    "+ two",
    "+",
    "* two",
    "1. two",
    "1) two",
    "1986.",
    "# two",
    "#",
    "> two",
    "===",
    "---",
    "--",
    "- - -",
    "```",
    "| two |",
    ":--|--:",
  ];

  it.each(looksLikeMarkdown)("keeps %j a line of its paragraph after a break", (line) => {
    const bold = { type: "bold" };
    const document = written(
      paragraph(text("One | two"), lineBreak(), text(line)),
      paragraph(text("One"), lineBreak(), text(line), lineBreak(), text("three")),
      paragraph(text("One", bold), lineBreak(bold), text(line, bold)),
      numbers(1, "One"),
      { type: "blockquote", content: [paragraph(text("One"), lineBreak(), text(line))] },
    );

    expect(stored(document)).toEqual(document);
    expect(stored(stored(document))).toEqual(document);
  });

  it.each(looksLikeMarkdown)("keeps %j a paragraph when nothing else stands in it", (line) => {
    const document = written(paragraph(text(line)), bullets(line), checks([line, true]));

    expect(stored(document)).toEqual(document);
  });

  it.each(["- two", "1. two", "# two"])("keeps an underlined %j a line, though Markdown has no underline", (line) => {
    const underline = { type: "underline" };

    expect(
      stored(written(paragraph(text(line, underline)), paragraph(text("One"), lineBreak(), text(line, underline)))),
    ).toEqual(written(paragraph(text(line)), paragraph(text("One"), lineBreak(), text(line))));
  });

  it.each(["    ", "\t", " "])(
    "leaves out blanks at the start of a line instead of making it a code block: %j",
    (blanks) => {
      expect(
        stored(written(paragraph(text(`${blanks}One`)), paragraph(text("Two"), lineBreak(), text(`${blanks}- three`)))),
      ).toEqual(written(paragraph(text("One")), paragraph(text("Two"), lineBreak(), text("- three"))));
    },
  );

  it("ends bold text before a break that ends it", () => {
    const bold = { type: "bold" };

    expect(stored(written(paragraph(text("One", bold), lineBreak(bold), text("Two"))))).toEqual(
      written(paragraph(text("One", bold), lineBreak(), text("Two"))),
    );
  });

  it("writes a heading with a break in one line, because Markdown ends a heading with its line", () => {
    expect(stored(written(heading(text("One"), lineBreak(), text("Two"))))).toEqual(written(heading(text("One Two"))));
  });
});

const link = {
  type: "link",
  attrs: {
    href: "https://example.com/a",
    target: null,
    rel: "noopener noreferrer nofollow",
    class: null,
    title: null,
  },
};

describe("bold, italic, crossed out and linked text", () => {
  const marks: Array<[string, { type: string; attrs?: object }]> = [
    ["bold", { type: "bold" }],
    ["italic", { type: "italic" }],
    ["crossed out", { type: "strike" }],
    ["linked", link],
  ];

  it.each(marks)(
    "ends %s text before the breaks at its end and starts it after the ones at its start",
    (_name, mark) => {
      for (const breaks of [1, 2, 3]) {
        const plain = Array.from({ length: breaks }, () => lineBreak());
        const marked = Array.from({ length: breaks }, () => lineBreak(mark));

        expect(stored(written(paragraph(text("One", mark), ...marked, text("two"))))).toEqual(
          written(paragraph(text("One", mark), ...plain, text("two"))),
        );
        expect(stored(written(paragraph(text("One"), ...marked, text("two", mark))))).toEqual(
          written(paragraph(text("One"), ...plain, text("two", mark))),
        );
        expect(stored(written(paragraph(text("One"), ...marked, text("two"))))).toEqual(
          written(paragraph(text("One"), ...plain, text("two"))),
        );
      }
    },
  );

  it.each(marks)("keeps %s text one piece when breaks stand inside it", (_name, mark) => {
    const document = written(paragraph(text("One", mark), lineBreak(mark), lineBreak(mark), text("two", mark)));

    expect(stored(document)).toEqual(document);
  });

  it.each(marks.slice(0, 3))("keeps a link inside %s text", (_name, mark) => {
    const document = written(paragraph(text("See ", mark), text("the page", link, mark), text(" today", mark)));
    const atTheEdges = written(paragraph(text("One", link, mark), text(" two ", mark), text("three", link, mark)));

    expect(sameApartFromBlanks(document, stored(document))).toBe(true);
    expect(sameApartFromBlanks(atTheEdges, stored(atTheEdges))).toBe(true);
  });

  it("closes the mark that ends first inside the one that goes on", () => {
    const [bold, italic] = [{ type: "bold" }, { type: "italic" }];
    const document = written(paragraph(text("One", bold, italic), text(" two", italic)));

    expect(serializeJSONToMarkdown(document)).toBe("***One** two*");
    expect(stored(document)).toEqual(document);
  });

  it.each([
    ["at its end", [text("Note:", { type: "bold" }), text("two")], "**Note**:two"],
    ["at its start", [text("two"), text("(new)", { type: "bold" }), text(" three")], "two(**new)** three"],
    ["and nothing else", [text("two"), text("!", { type: "bold" }), text("three")], "two!three"],
  ])("shows no asterisks where a word touches bold text with a sign %s", (_place, content, markdown) => {
    const document = written(paragraph(...content));

    expect(serializeJSONToMarkdown(document)).toBe(markdown);
    expect(roundTrip(markdown)).toBe(markdown);
  });
});

describe("signs Markdown reads in its own way", () => {
  const code = (value: string) => ({ type: "codeBlock", attrs: { language: null }, content: [text(value)] });

  it("keeps the second paragraph and the inner list of a point with two or more digits inside its point", () => {
    const document = written({
      type: "orderedList",
      attrs: { start: 9, type: null },
      content: ["Nine", "Ten", "Eleven"].map((item) => ({
        type: "listItem",
        content: [paragraph(text(item)), paragraph(text("More")), bullets("Inside")],
      })),
    });

    expect(stored(document)).toEqual(document);
  });

  it.each(["a\n```\nb", "````\na\n````", "```ts"])("keeps a code block whole that shows a fence: %j", (value) => {
    const document = written(code(value), paragraph(text("After")));

    expect(stored(document)).toEqual(document);
  });

  it.each(["a`b", "`a`", "`", "``a`b", " a ", " `a` "])(
    "keeps the backticks and blanks of code in a line: %j",
    (value) => {
      const document = written(paragraph(text("See "), text(value, { type: "code" }), text(" here")));

      expect(stored(document)).toEqual(document);
    },
  );

  it.each([
    "Ada <ada@example.com>",
    "<https://example.com>",
    "&amp; and &copy; and &#35;",
    "a < b > c & d",
    "AT&T; R&D",
  ])("keeps %j as it was typed", (value) => {
    const document = written(paragraph(text(value)), heading(text(value)), bullets(value));

    expect(stored(document)).toEqual(document);
  });

  it.each(["C #", "Plan ##"])("keeps the sign at the end of the heading %j", (value) => {
    const document = written(heading(text(value)));

    expect(stored(document)).toEqual(document);
  });

  it.each([
    ["https://example.com/a b", "https://example.com/a%20b"],
    ["https://example.com/a)", "https://example.com/a)"],
    ["https://example.com/(a", "https://example.com/(a"],
    ["https://example.com/a_(b)", "https://example.com/a_(b)"],
  ])("keeps the link to %s a link", (href, read) => {
    const linked = (target: string) =>
      written(paragraph(text("One", { ...link, attrs: { ...link.attrs, href: target } }), text(" two")));

    expect(stored(linked(href))).toEqual(linked(read));
  });

  it("writes a link with a pair of brackets as before", () => {
    expect(roundTrip("[One](https://example.com/a_(b))")).toBe("[One](https://example.com/a_(b))");
  });
});

describe("sameApartFromBlanks", () => {
  it.each([
    ["a blank at the end", written(paragraph(text("One ")))],
    ["a line break at the end", written(paragraph(text("One"), lineBreak()), paragraph(text("Two")))],
    ["an empty paragraph", written(paragraph(text("One")), { type: "paragraph" }, paragraph(text("Two")))],
    ["a blank inside bold text", written(paragraph(text("Note: ", { type: "bold" }), text("two")))],
    [
      "a list the editor calls tight",
      written({
        type: "bulletList",
        attrs: { tight: true },
        content: [{ type: "listItem", content: [paragraph(text("One"))] }],
      }),
    ],
    [
      "a link that opens in a new tab",
      written(paragraph(text("One", { type: "link", attrs: { href: "https://example.com", target: "_blank" } }))),
    ],
  ])("takes the stored text for the written one with %s", (_case, document) => {
    expect(stored(document)).not.toEqual(document);
    expect(sameApartFromBlanks(document, stored(document))).toBe(true);
  });

  it.each([
    ["an underline", written(paragraph(text("One", { type: "underline" })))],
    [
      "a table without a header",
      written({
        type: "table",
        content: [{ type: "tableRow", content: [{ type: "tableCell", content: [paragraph(text("One"))] }] }],
      }),
    ],
    [
      "two paragraphs in a cell of a table",
      written({
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [paragraph(text("Open"))] }] },
          {
            type: "tableRow",
            content: [{ type: "tableCell", content: [paragraph(text("One")), paragraph(text("Two"))] }],
          },
        ],
      }),
    ],
    [
      "a list item that begins with an empty line",
      written({
        type: "bulletList",
        content: [{ type: "listItem", content: [{ type: "paragraph" }, paragraph(text("One"))] }],
      }),
    ],
  ])("notices what Markdown cannot hold: %s", (_case, document) => {
    expect(sameApartFromBlanks(document, stored(document))).toBe(false);
  });

  it.each([
    ["another word", "One two", "One three"],
    ["a word less", "One two", "One"],
    ["another heading level", "# One", "## One"],
    ["another checkbox", "- [ ] One", "- [x] One"],
    ["other formatting", "One **two**", "One two"],
    ["a line break between two words", "One\\\ntwo", "One two"],
  ])("tells %s apart", (_case, left, right) => {
    expect(sameApartFromBlanks(parseMarkdownToJSON(left), parseMarkdownToJSON(right))).toBe(false);
  });
});
