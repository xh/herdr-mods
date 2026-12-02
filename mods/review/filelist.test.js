// Run: node --test filelist.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTree, buildTreeSteps, byName, mergeFiles, parseIgnored, parseListing, sameFiles, sortFiles, treeItems, treeMove, walkTree } from "./filelist.js";

const f = (path, extra = {}) => ({ path, status: "", add: 0, del: 0, ...extra });

test("sortFiles ignores case, so capitalized names don't jump to the top", () => {
  const paths = sortFiles([f("b.js"), f("README.md"), f("a.js"), f("CLAUDE.md"), f("Zeta/x"), f("alpha/y")]).map((x) => x.path);
  assert.deepEqual(paths, ["a.js", "alpha/y", "b.js", "CLAUDE.md", "README.md", "Zeta/x"]);
});

test("sortFiles breaks case-only ties by exact text", () => {
  assert.deepEqual(sortFiles([f("a"), f("A")]).map((x) => x.path), ["A", "a"]);
});

test("byName sorts folder entries the same way", () => {
  assert.deepEqual(byName([["src"], ["Docs"], ["bin"]], ([n]) => n).map(([n]) => n), ["bin", "Docs", "src"]);
});

test("sameFiles compares path, status, counts and untracked flag in order", () => {
  const a = [f("a", { add: 1 }), f("b")];
  assert.equal(sameFiles(a, a), true);
  assert.equal(sameFiles(a, [f("a", { add: 1 }), f("b")]), true);
  assert.equal(sameFiles(a, [f("a", { add: 2 }), f("b")]), false);
  assert.equal(sameFiles(a, [f("b"), f("a", { add: 1 })]), false);
  assert.equal(sameFiles(a, [f("a", { add: 1 })]), false);
  assert.equal(sameFiles([f("a")], [f("a", { fresh: true })]), false);
});

test("treeItems lists a folder's files before its subfolders, folders by name ignoring case", () => {
  const files = sortFiles([f("src/b.js"), f("README.md"), f("Docs/x.md"), f("src/a.js"), f("bin/run")]);
  const rows = treeItems(files, { has: () => false }).map((x) => (x.dir ? `${x.path}/` : files[x.i].path));
  assert.deepEqual(rows, ["README.md", "bin/", "bin/run", "Docs/", "Docs/x.md", "src/", "src/a.js", "src/b.js"]);
});

test("treeItems hides folded folders and compacts single-child chains", () => {
  const files = [f("a/b/c.js"), f("d/e.js")];
  const rows = treeItems(files, { has: (p) => p === "d" }).map((x) => (x.dir ? `${x.path}/${x.open ? "" : " (closed)"}` : files[x.i].path));
  assert.deepEqual(rows, ["a/b/", "a/b/c.js", "d/ (closed)"]);
});

test("buildTreeSteps pauses every `size` files and builds the same tree as buildTree", () => {
  const files = sortFiles(["a/1", "a/2", "b/3", "c", "d/e/4"].map((p) => f(p)));
  const steps = buildTreeSteps(files, 2);
  let pauses = 0, r;
  while (!(r = steps.next()).done) pauses++;
  assert.equal(pauses, 2);
  const open = { has: () => false };
  assert.deepEqual(walkTree(r.value, open), walkTree(buildTree(files), open));
  assert.equal(r.value.files, files);
});

test("treeMove steps over folders and files alike, clamped at the ends", () => {
  const files = sortFiles([f("README.md"), f("src/a.js"), f("src/b.js"), f("docs/x.md")]);
  const items = treeItems(files, { has: (p) => p === "docs" }); // README.md, docs/ (closed), src/, src/a.js, src/b.js
  assert.deepEqual(treeMove(items, -1, 1), { to: 0 });
  assert.deepEqual(treeMove(items, 0, 1), { to: 1 });
  assert.deepEqual(treeMove(items, 1, 1), { to: 2 });
  assert.deepEqual(treeMove(items, 4, 1), { to: 4 });
  assert.deepEqual(treeMove(items, 2, Infinity), { to: 4 });
  assert.deepEqual(treeMove(items, 2, -Infinity), { to: 0 });
});

test("treeMove right opens a closed folder, then steps into it; left closes, then goes to the parent", () => {
  const files = sortFiles([f("README.md"), f("src/a.js"), f("docs/x.md")]);
  const items = treeItems(files, { has: (p) => p === "docs" }); // README.md, docs/ (closed), src/, src/a.js
  assert.deepEqual(treeMove(items, 1, "right"), { toggle: "docs" });
  assert.deepEqual(treeMove(items, 2, "right"), { to: 3 });
  assert.equal(treeMove(items, 3, "right"), null);
  assert.deepEqual(treeMove(items, 3, "left"), { to: 2 });
  assert.deepEqual(treeMove(items, 2, "left"), { toggle: "src" });
  assert.equal(treeMove(items, 1, "left"), null);
  assert.deepEqual(treeMove(items, 1, "toggle"), { toggle: "docs" });
  assert.equal(treeMove(items, 0, "toggle"), null);
});

test("parseIgnored keeps ignored folders as single folder entries", () => {
  const out = parseIgnored(".env\nnode_modules/\n.idea/compiler.xml\n");
  assert.deepEqual(out.map((x) => [x.path, Boolean(x.dir)]), [[".env", false], ["node_modules", true], [".idea/compiler.xml", false]]);
  assert.ok(out.every((x) => x.ignored));
});

test("an ignored folder shows as a folder of its own, dimmed, until its contents load", () => {
  const files = sortFiles([f("a.js"), ...parseIgnored("node_modules/\nbuild/out/\n")]);
  const items = treeItems(files, { has: () => true });
  // A plain parent with one ignored child folds into it, as single-child chains do; the ignored end is never folded on.
  assert.deepEqual(items.map((x) => [x.dir ? `${x.path}/` : files[x.i].path, Boolean(x.ignored)]), [["a.js", false], ["build/out/", true], ["node_modules/", true]]);
});

test("parseListing lists one level and caps it with a 'more' row", () => {
  const out = parseListing("node_modules", "react/\nlodash/\n.modules.yaml\nzod/\n", 3);
  assert.deepEqual(out.map((x) => [x.path, Boolean(x.dir), Boolean(x.more)]), [
    ["node_modules/react", true, false], ["node_modules/lodash", true, false], ["node_modules/.modules.yaml", false, false], ["node_modules/… 1 more", false, true]]);
});

test("mergeFiles skips paths already listed", () => {
  assert.deepEqual(mergeFiles([f("a"), f("b")], [f("b"), f("c"), f("c")]).map((x) => x.path), ["a", "b", "c"]);
});

test("sameFiles notices a folder entry turning into a file", () => {
  assert.equal(sameFiles([f("x", { dir: true })], [f("x")]), false);
});
