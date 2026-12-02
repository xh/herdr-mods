import { test } from "node:test";
import assert from "node:assert/strict";
import { rankFiles, splitPath, joinPath } from "../mods/xh-md-picker/rank.js";
import { resolveLink } from "../mods/xh-reader/links.js";

const files = ["docs/upgrade-notes/v80-grid.md", "cmp/grid/README.md", "docs/grid.md", "README.md", "CHANGELOG.md", "docs/a/b/c/deep.md"];

test("empty query: READMEs first, then shorter paths", () => {
  assert.deepEqual(rankFiles(files, "").slice(0, 3), ["README.md", "cmp/grid/README.md", "CHANGELOG.md"]);
});
test("basename match beats path-only match", () => {
  assert.deepEqual(rankFiles(["grid/notes.md", "docs/grid.md"], "grid")[0], "docs/grid.md");
});
test("fuzzy subsequence match, case-insensitive", () => {
  assert.ok(rankFiles(files, "ugrd").includes("docs/upgrade-notes/v80-grid.md"));
  assert.ok(rankFiles(files, "CHANGE").includes("CHANGELOG.md"));
});
test("non-matches drop out", () => {
  assert.deepEqual(rankFiles(files, "zzz"), []);
});

test("relative md link", () => {
  assert.deepEqual(resolveLink("/r/docs/a.md", "./b.md"), { kind: "md", path: "/r/docs/b.md" });
  assert.deepEqual(resolveLink("/r/docs/a.md", "../x/c.md#part"), { kind: "md", path: "/r/x/c.md" });
});
test("absolute md link", () => {
  assert.deepEqual(resolveLink("/r/docs/a.md", "/r/z.markdown"), { kind: "md", path: "/r/z.markdown" });
});
test("web link", () => {
  assert.deepEqual(resolveLink("/r/a.md", "https://xh.io/x"), { kind: "web", url: "https://xh.io/x" });
});
test("anchor-only and non-md links", () => {
  assert.deepEqual(resolveLink("/r/a.md", "#top"), { kind: "other" });
  assert.deepEqual(resolveLink("/r/a.md", "./img.png"), { kind: "other" });
});
test("splitPath: folder to list and file filter", () => {
  assert.deepEqual(splitPath("~/dev/reports/"), { dir: "~/dev/reports/", rest: "" });
  assert.deepEqual(splitPath("~/dev/reports/hand"), { dir: "~/dev/reports/", rest: "hand" });
  assert.deepEqual(splitPath("/"), { dir: "/", rest: "" });
});
test("joinPath: no doubled slash", () => {
  assert.equal(joinPath("/", "a.md"), "/a.md");
  assert.equal(joinPath("/x/", "a.md"), "/x/a.md");
  assert.equal(joinPath("/x", "a.md"), "/x/a.md");
});
