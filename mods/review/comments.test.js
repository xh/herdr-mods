import { describe, expect, test } from "./testing.js";
import { anchorOf, formatReview, layoutDiff, snippet, wrap } from "./comments.js";

const rows = [
  { kind: "@", text: "@@ -10,6 +10,7 @@" },
  { kind: " ", old: 10, next: 10, text: "a" },
  { kind: " ", old: 11, next: 11, text: "b" },
  { kind: "-", old: 12, text: "old c" },
  { kind: "+", next: 12, text: "new c" },
  { kind: "+", next: 13, text: "new d" },
  { kind: " ", old: 13, next: 14, text: "e" },
  { kind: "@", text: "@@ -40 +41 @@" },
  { kind: " ", old: 40, next: 41, text: "far" },
];

describe("anchorOf", () => {
  test("new side for added and context lines, old side for removed", () => {
    expect(anchorOf(rows[4])).toEqual({ side: "new", line: 12 });
    expect(anchorOf(rows[1])).toEqual({ side: "new", line: 10 });
    expect(anchorOf(rows[3])).toEqual({ side: "old", line: 12 });
    expect(anchorOf(rows[0])).toBeNull();
  });
});

describe("snippet", () => {
  test("marks the commented line, keeps context inside the hunk", () => {
    expect(snippet(rows, 4, 2)).toEqual([
      "  11   b",
      "  12 - old c",
      "> 12 + new c",
      "  13 + new d",
      "  14   e",
    ]);
  });

  test("defaults to one line either side", () => {
    expect(snippet(rows, 4)).toEqual(["  12 - old c", "> 12 + new c", "  13 + new d"]);
  });

  test("stops at hunk headers", () => {
    expect(snippet(rows, 8, 3)).toEqual(["> 41   far"]);
  });
});

describe("wrap", () => {
  test("breaks at spaces within the width, keeps explicit lines", () => {
    expect(wrap("one two three four", 9)).toEqual(["one two", "three", "four"]);
    expect(wrap("a\nb", 10)).toEqual(["a", "b"]);
  });

  test("hard-breaks a word longer than the width", () => {
    expect(wrap("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });
});

describe("layoutDiff", () => {
  const c = (id, side, line) => ({ id, file: "f.js", side, line, text: id });

  test("puts each comment after its anchor row, in id order", () => {
    const items = layoutDiff(rows, [c("b", "new", 12), c("a", "new", 12), c("o", "old", 12)]);
    const shape = items.map((x) => (x.row ? x.index : x.comment.id));
    expect(shape).toEqual([0, 1, 2, 3, "o", 4, "a", "b", 5, 6, 7, 8]);
  });

  test("comments whose line isn't in the diff come first, marked stale", () => {
    const items = layoutDiff(rows, [c("x", "new", 99)]);
    expect(items[0]).toMatchObject({ comment: { id: "x" }, stale: true });
    expect(items[1]).toMatchObject({ row: rows[0], index: 0 });
  });
});

describe("formatReview", () => {
  test("sorted by file then line, location, snippet, then text", () => {
    const out = formatReview("dotfiles", [
      { file: "b.js", side: "new", line: 5, context: ["> 5 + x"], text: "second" },
      { file: "a.js", side: "old", line: 9, context: ["> 9 - y"], text: "  first\n\nline two  " },
    ]);
    expect(out).toBe([
      "Review comments on dotfiles:",
      "",
      "a.js:9 (removed)",
      "> 9 - y",
      "first",
      "line two",
      "",
      "b.js:5",
      "> 5 + x",
      "second",
    ].join("\n"));
  });
});
