import { test } from "node:test";
import assert from "node:assert/strict";
import { splitLines, headingAbove, makeComment, reanchor, relPath, formatComment, formatMessage } from "../mods/xh-reader/review/review.js";

const doc = splitLines([
  "# Title", "", "## Install", "", "Run pnpm install from the root.", "Then start the dev server.", "",
  "## Config", "", "```sh", "# not a heading", "export X=1", "```", "", "Set the env vars.", "",
].join("\n"));

test("splitLines: strips CR and one trailing empty line", () => {
  assert.deepEqual(splitLines("a\r\nb\r\n"), ["a", "b"]);
  assert.deepEqual(splitLines("a\n\n"), ["a", ""]);
  assert.deepEqual(splitLines(""), [""]);
});

test("headingAbove: nearest heading, skipping fenced code", () => {
  assert.equal(headingAbove(doc, 6), "## Install");
  assert.equal(headingAbove(doc, 12), "## Config");
  assert.equal(headingAbove(doc, 15), "## Config");
  assert.equal(headingAbove(["plain", "text"], 2), null);
});

test("makeComment: quote and heading from the lines", () => {
  const c = makeComment({ file: "/r/a.md", on: null, start: 5, end: 6, lines: doc, text: "hi" });
  assert.deepEqual(c.quote, ["Run pnpm install from the root.", "Then start the dev server."]);
  assert.equal(c.heading, "## Install");
  assert.equal(c.outdated, false);
  assert.ok(c.id);
});

test("reanchor: unchanged, moved, nearest duplicate, gone", () => {
  const c = makeComment({ file: "/r/a.md", on: null, start: 5, end: 6, lines: doc, text: "hi" });
  assert.equal(reanchor(c, doc), c);
  const moved = reanchor(c, ["x", "y", "z", ...doc]);
  assert.deepEqual([moved.start, moved.end, moved.outdated], [8, 9, false]);
  const dup = [...doc.slice(0, 4), "a", "b", "c", ...doc.slice(4), ...doc];
  assert.equal(reanchor(c, dup).start, 8);
  const gone = reanchor(c, ["nothing"]);
  assert.deepEqual([gone.start, gone.end, gone.outdated], [5, 6, true]);
  assert.deepEqual(gone.quote, c.quote);
});

test("relPath: relative inside cwd, absolute outside", () => {
  assert.equal(relPath("/r/docs/a.md", "/r"), "docs/a.md");
  assert.equal(relPath("/r/docs/a.md", "/r/"), "docs/a.md");
  assert.equal(relPath("/other/a.md", "/r"), "/other/a.md");
  assert.equal(relPath("/r2/a.md", "/r"), "/r2/a.md");
  assert.equal(relPath("/r/a.md", null), "/r/a.md");
});

test("formatComment: context, markers, heading", () => {
  const c = makeComment({ file: "/r/docs/setup.md", on: null, start: 5, end: 6, lines: doc, text: "This skips JDK 21." });
  assert.equal(formatComment(c, doc, "/r"), [
    'docs/setup.md lines 5-6, under "## Install":',
    "```",
    "   3  ## Install",
    "   4",
    ">  5  Run pnpm install from the root.",
    ">  6  Then start the dev server.",
    "   7",
    "   8  ## Config",
    "```",
    "",
    "Comment: This skips JDK 21.",
  ].join("\n"));
});

test("formatComment: clips context at the file start, pads numbers", () => {
  const lines = Array.from({ length: 12 }, (_, i) => `l${i + 1}`);
  const c = makeComment({ file: "/r/a.md", on: null, start: 1, end: 1, lines, text: "x" });
  assert.equal(formatComment(c, lines, "/r"), ["a.md line 1:", "```", ">  1  l1", "   2  l2", "   3  l3", "```", "", "Comment: x"].join("\n"));
  const d = makeComment({ file: "/r/a.md", on: null, start: 10, end: 10, lines, text: "y" });
  assert.equal(formatComment(d, lines, "/r").split("\n")[2], "    8  l8");
});

test("formatComment: outdated has no context", () => {
  const c = { ...makeComment({ file: "/r/a.md", on: null, start: 15, end: 15, lines: doc, text: "Name them." }), outdated: true };
  assert.equal(formatComment(c, doc, "/r"), [
    'a.md line 15 (outdated: the text has changed since), under "## Config":',
    "```",
    ">  15  Set the env vars.",
    "```",
    "",
    "Comment: Name them.",
  ].join("\n"));
});

test("formatComment: fence outgrows backtick runs in the quote", () => {
  const lines = ["```sh", "x", "```"];
  const c = makeComment({ file: "/r/a.md", on: null, start: 2, end: 2, lines, text: "y" });
  const out = formatComment(c, lines, "/r").split("\n");
  assert.equal(out[1], "````");
  assert.equal(out[5], "````");
});

test("formatMessage: one comment has no header, several do", () => {
  const a = makeComment({ file: "/r/a.md", on: null, start: 15, end: 15, lines: doc, text: "one" });
  const b = makeComment({ file: "/r/a.md", on: null, start: 1, end: 1, lines: doc, text: "two" });
  const by = { "/r/a.md": doc };
  assert.equal(formatMessage([a], by, "/r"), formatComment(a, doc, "/r"));
  const msg = formatMessage([a, b], by, "/r");
  assert.ok(msg.startsWith("Review comments (2):\n\n"));
  assert.ok(msg.includes("\n\na.md line 1, under \"# Title\":"));
});
