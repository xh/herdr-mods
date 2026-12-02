import { test } from "node:test";
import assert from "node:assert/strict";
import { rawMdPath } from "../mods/xh-reader/links.js";

test("rawMdPath: plain, relative and home paths", () => {
  assert.equal(rawMdPath("/srv/app/README.md"), "/srv/app/README.md");
  assert.equal(rawMdPath("docs/guide.markdown"), "docs/guide.markdown");
  assert.equal(rawMdPath("~/notes/todo.md"), "~/notes/todo.md");
  assert.equal(rawMdPath("'docs/a b.md'"), "docs/a b.md");
});

test("rawMdPath: drops line suffixes", () => {
  assert.equal(rawMdPath("README.md:12"), "README.md");
  assert.equal(rawMdPath("README.md:12:3"), "README.md");
  assert.equal(rawMdPath("README.md:5-12"), "README.md");
  assert.equal(rawMdPath("README.md#L5"), "README.md");
  assert.equal(rawMdPath("README.md#L5-L12"), "README.md");
});

test("rawMdPath: file URIs", () => {
  assert.equal(rawMdPath("file:///srv/app/My%20Doc.md"), "/srv/app/My Doc.md");
  assert.equal(rawMdPath("file://host/srv/a.md"), "/srv/a.md");
});

test("rawMdPath: not markdown", () => {
  assert.equal(rawMdPath("src/main.rs:12"), null);
  assert.equal(rawMdPath("README.mdx"), null);
});
