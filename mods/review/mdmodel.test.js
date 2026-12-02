import { describe, expect, test } from "./testing.js";
import { columnWidths, parse, pieces, plain, resolveLink, runs } from "./mdmodel.js";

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
