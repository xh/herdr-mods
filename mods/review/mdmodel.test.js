import { describe, expect, test } from "./testing.js";
import { chunks, columnWidths, parse, pieces, plain, resolveLink, runs, sections, splitFrontmatter } from "./mdmodel.js";

const inline = (md) => runs(parse(md)[0].tokens);

describe("runs", () => {
  test("flattens nested styles", () => {
    expect(inline("a **b [c](http://x)** `d` ~~e~~")).toEqual([
      { text: "a " },
      { bold: true, text: "b " },
      { bold: true, href: "http://x", text: "c" },
      { text: " " },
      { code: true, text: "d" },
      { text: " " },
      { del: true, text: "e" },
    ]);
  });

  test("unescapes entities and keeps images as their alt text", () => {
    expect(inline("x & y ![logo](a.png)")).toEqual([{ text: "x & y " }, { image: true, href: "a.png", text: "logo" }]);
  });
});

describe("pieces", () => {
  test("splits words keeping trailing space and style", () => {
    expect(pieces([{ text: "one two " }, { bold: true, text: "three" }, { br: true }])).toEqual([
      { text: "one " }, { text: "two " }, { bold: true, text: "three" }, { br: true },
    ]);
  });

  test("keeps code spans whole", () => {
    expect(pieces([{ code: true, text: "qmk compile" }, { text: " ok" }])).toEqual([{ code: true, text: "qmk compile" }, { text: " " }, { text: "ok" }]);
  });
});

describe("plain", () => {
  test("only unstyled runs", () => {
    expect(plain([{ text: "a" }, { text: "b" }])).toBe(true);
    expect(plain([{ text: "a" }, { code: true, text: "b" }])).toBe(false);
  });
});

describe("tables", () => {
  test("parse with alignment and inline cells", () => {
    const [t] = parse("| a | b |\n|:--|--:|\n| 1 | *two* |\n");
    expect(t.type).toBe("table");
    expect(t.align).toEqual(["left", "right"]);
    expect(runs(t.rows[0][1].tokens)).toEqual([{ italic: true, text: "two" }]);
  });

  test("column widths fit, or scale down with a floor", () => {
    expect(columnWidths([100, 200], 400)).toEqual([100, 200]);
    expect(columnWidths([100, 300], 200)).toEqual([60, 150]);
    expect(columnWidths([40, 400], 200)).toEqual([40, 181]);
  });
});

describe("task lists", () => {
  test("items carry task state, and their text drops the checkbox", () => {
    const [list] = parse("- [x] done\n- [ ] todo\n");
    const item = list.items[0];
    expect([item.task, item.checked]).toEqual([true, true]);
    const text = item.tokens.find((t) => t.type !== "checkbox");
    expect(runs(text.tokens ?? [text])).toEqual([{ text: "done" }]);
  });
});

describe("resolveLink", () => {
  test("relative to the file's folder, or the repo root with a leading slash", () => {
    expect(resolveLink("docs/a.md", "b.md")).toBe("docs/b.md");
    expect(resolveLink("docs/a.md", "../README.md#usage")).toBe("README.md");
    expect(resolveLink("docs/a.md", "./x/./y.md")).toBe("docs/x/y.md");
    expect(resolveLink("docs/a.md", "/AGENTS.md")).toBe("AGENTS.md");
    expect(resolveLink("docs/a.md", "#section")).toBe(null);
  });
});

describe("soft breaks", () => {
  test("become spaces", () => {
    expect(inline("one **two**\nthree")).toEqual([{ text: "one " }, { bold: true, text: "two" }, { text: " three" }]);
  });
});

describe("splitFrontmatter", () => {
  test("no frontmatter", () => {
    expect(splitFrontmatter("# Title\n\nText")).toEqual({ fields: null, body: "# Title\n\nText" });
    expect(splitFrontmatter("Intro\n---\nmore")).toEqual({ fields: null, body: "Intro\n---\nmore" });
    expect(splitFrontmatter("---\nname: x\nno close").fields).toBeNull();
  });

  test("simple keys", () => {
    const r = splitFrontmatter("---\nname: xh-curate\ndescription: Does a thing: well.\n---\n\n# Title\n");
    expect(r.fields).toEqual([{ key: "name", value: "xh-curate" }, { key: "description", value: "Does a thing: well." }]);
    expect(r.body).toBe("\n# Title\n");
  });

  test("quotes, CRLF, BOM and ... close", () => {
    const r = splitFrontmatter("\uFEFF---\r\ntitle: \"Hi: there\"\r\nalt: 'x'\r\n...\r\nBody");
    expect(r.fields).toEqual([{ key: "title", value: "Hi: there" }, { key: "alt", value: "x" }]);
    expect(r.body).toBe("Body");
  });

  test("lists and block scalars join their key", () => {
    const r = splitFrontmatter("---\ntags:\n  - a\n  - b\ndesc: >\n  one\n  two\n---\n");
    expect(r.fields).toEqual([{ key: "tags", value: "a, b" }, { key: "desc", value: "one two" }]);
  });

  test("parse puts a frontmatter token first, and no heading", () => {
    const tokens = parse("---\nname: x\n---\n\n# Title\n");
    expect(tokens[0]).toEqual({ type: "frontmatter", fields: [{ key: "name", value: "x" }] });
    expect(tokens.filter((t) => t.type === "heading").length).toBe(1);
  });
});

describe("sections", () => {
  const long = "word ".repeat(20) + "\n\n";

  test("cuts before headings and keeps all the text", () => {
    const text = `# A\n\n${long}## B\n\n${long}## C\n\nend\n`;
    const parts = sections(text, 50);
    expect(parts.map((p) => p.split("\n")[0])).toEqual(["# A", "## B", "## C"]);
    expect(parts.join("")).toEqual(text);
  });
});

describe("parse of a long doc", () => {
  test("matches a parse in one piece, links from later sections included", () => {
    const body = "Some **text** with a [link][ref] and `code`.\n\n- one\n- two\n\n".repeat(60);
    const tokens = parse(`# A\n\n${body}## B\n\n${body}[ref]: http://x\n`);
    expect(tokens.filter((t) => t.type === "heading").map((t) => t.text)).toEqual(["A", "B"]);
    expect(runs(tokens.find((t) => t.type === "paragraph").tokens).find((r) => r.href)).toEqual({ href: "http://x", text: "link" });
  });
});

describe("parse around a cut", () => {
  const long = "word ".repeat(700) + "\n\n";
  const types = (md) => parse(md).filter((t) => t.type !== "space").map((t) => t.type);

  test("a fence or HTML block that holds a heading stays whole", () => {
    for (const [block, type] of [["```sh\n\n# no\n```", "code"], ["~~~\n```\n\n# no\n~~~", "code"], ["<!--\n\n# no\n-->", "html"], ["<pre>\n\n# no\n</pre>", "html"]]) {
      expect(types(`${long}${block}\n\n# yes\n`)).toEqual(["paragraph", type, "heading"]);
    }
  });

  test("an unclosed fence runs to the end", () => {
    expect(types(`${long}\`\`\`\n\n# no\n\n${long}# no\n`)).toEqual(["paragraph", "code"]);
  });
});

describe("chunks", () => {
  test("groups tokens by source size, in order", () => {
    const tk = (n) => ({ raw: "x".repeat(n) });
    expect(chunks([tk(4), tk(4), tk(4), tk(30), tk(1)], 10).map((c) => c.length)).toEqual([2, 1, 1, 1]);
    expect(chunks([])).toEqual([]);
  });

  test("cuts a long list between items and keeps the numbering", () => {
    const [list] = parse(["3. one", "4. two", "5. three", "6. four"].join("\n"));
    const parts = chunks([list], 16);
    expect(parts.map((c) => c[0].items.map((it) => it.text))).toEqual([["one", "two"], ["three", "four"]]);
    expect(parts.map((c) => c[0].start)).toEqual([3, 5]);
    expect(parts.map((c) => c[0].gap)).toEqual([undefined, 3]);
  });

  test("cuts a long table between rows, with the whole table's column lengths", () => {
    const [table] = parse("| a | b |\n|---|---|\n| 1 | long cell |\n| 2 | x |\n| 3 | y |\n");
    const parts = chunks([table], 20).map((c) => c[0]);
    expect(parts.map((p) => p.rows.map((r) => r[0].text))).toEqual([["1"], ["2", "3"]]);
    expect(parts.map((p) => [p.from, p.last, p.gap])).toEqual([[0, false, undefined], [1, true, 0]]);
    expect(parts.map((p) => p.lens)).toEqual([[1, 9], [1, 9]]);
  });
});
