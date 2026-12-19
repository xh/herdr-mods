import { test } from "node:test";
import assert from "node:assert/strict";
import { splitFrontmatter } from "../mods/xh-reader/frontmatter.js";

test("splitFrontmatter: no frontmatter", () => {
  assert.deepEqual(splitFrontmatter("# Title\n\nText"), { fields: null, body: "# Title\n\nText" });
  assert.deepEqual(splitFrontmatter("Intro\n---\nmore"), { fields: null, body: "Intro\n---\nmore" });
  assert.equal(splitFrontmatter("---\nname: x\nno close").fields, null);
});

test("splitFrontmatter: simple keys", () => {
  const r = splitFrontmatter("---\nname: xh-curate\ndescription: Does a thing: well.\n---\n\n# Title\n");
  assert.deepEqual(r.fields, [{ key: "name", value: "xh-curate" }, { key: "description", value: "Does a thing: well." }]);
  assert.equal(r.body, "\n# Title\n");
});

test("splitFrontmatter: quotes, CRLF, BOM and ... close", () => {
  const r = splitFrontmatter("\uFEFF---\r\ntitle: \"Hi: there\"\r\nalt: 'x'\r\n...\r\nBody");
  assert.deepEqual(r.fields, [{ key: "title", value: "Hi: there" }, { key: "alt", value: "x" }]);
  assert.equal(r.body, "Body");
});

test("splitFrontmatter: lists and block scalars join their key", () => {
  const r = splitFrontmatter("---\ntags:\n  - a\n  - b\ndesc: >\n  one\n  two\n---\n");
  assert.deepEqual(r.fields, [{ key: "tags", value: "a, b" }, { key: "desc", value: "one two" }]);
});
