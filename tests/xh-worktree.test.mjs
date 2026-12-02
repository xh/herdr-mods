import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, readRefs, pickRows, RECENT } from "../mods/xh-worktree/rows.js";

const list = [
  { path: "/r/app", branch: "develop", main: true },
  { path: "/w/app/fix-login", branch: "fix-login", main: false },
  { path: "/w/app/chart-spike", branch: "chart-spike", main: false },
];
const refOut = [
  "refs/heads/develop\t100",
  "refs/heads/fix-login\t200",
  "refs/heads/chart-spike\t150",
  "refs/heads/grid-fix\t300",
  "refs/remotes/origin/HEAD\t100",
  "refs/remotes/origin/develop\t100",
  "refs/remotes/origin/grid-fix\t350",
  "refs/remotes/origin/blueprints\t900",
  "refs/remotes/origin/grid\t50",
  ...Array.from({ length: 8 }, (_, i) => `refs/remotes/origin/old-${i}\t${10 + i}`),
].join("\n");
const { branches, refs } = readRefs(refOut, list);
const rows = (text) => pickRows(text, list, refs, branches);
const names = (text) => rows(text).map((r) => `${r.ref ? "ref" : r.create ? "new" : "wt"}:${r.branch}`);

test("parse takes a name or name from base", () => {
  assert.deepEqual([...parse("foo")].slice(1), ["foo", undefined]);
  assert.deepEqual([...parse(" foo from develop ")].slice(1), ["foo", "develop"]);
  assert.deepEqual([...parse("foo off main")].slice(1), ["foo", "main"]);
  assert.equal(parse("two words"), null);
  assert.equal(parse(""), null);
});

test("readRefs merges local and origin, drops HEAD and checked-out branches, newest first", () => {
  assert.deepEqual(refs.slice(0, 3), [
    { branch: "blueprints", at: 900, local: false },
    { branch: "grid-fix", at: 350, local: true },
    { branch: "grid", at: 50, local: false },
  ]);
  assert.ok(!refs.some((b) => ["HEAD", "develop", "fix-login", "chart-spike"].includes(b.branch)));
  assert.ok(branches.has("fix-login") && branches.has("blueprints") && !branches.has("HEAD"));
});

test("empty input: every checkout, then the RECENT newest branches, no create row", () => {
  const r = rows("");
  assert.equal(r.filter((x) => !x.create).length, 3);
  assert.equal(r.filter((x) => x.ref).length, RECENT);
  assert.ok(!r.some((x) => x.create && !x.ref));
});

test("a partial name finds branches beyond the recent few", () => {
  assert.deepEqual(names("old-0"), ["ref:old-0"]);
  assert.deepEqual(names("old"), [...Array.from({ length: 8 }, (_, i) => `ref:old-${7 - i}`), "new:old"]);
});

test("checkouts first, then branches, then the create row", () => {
  assert.deepEqual(names("fi"), ["wt:fix-login", "ref:grid-fix", "new:fi"]);
});

test("an exact branch name sorts first and replaces the create row", () => {
  assert.deepEqual(names("grid"), ["ref:grid", "ref:grid-fix"]);
  const row = rows("grid")[0];
  assert.equal(row.existing, true);
  assert.equal(row.base, null);
});

test("a checked-out branch gives no create row", () => {
  assert.deepEqual(names("fix-login"), ["wt:fix-login"]);
});

test("a new name gets a create row, existing only when the branch exists", () => {
  const r = rows("brand-new");
  assert.deepEqual(names("brand-new"), ["new:brand-new"]);
  assert.equal(r[0].existing, false);
});

test("name from base keeps a create row even when the branch exists", () => {
  const r = rows("grid from develop");
  assert.deepEqual(names("grid from develop"), ["ref:grid", "ref:grid-fix", "new:grid"]);
  assert.deepEqual([r.at(-1).base, r.at(-1).existing], ["develop", false]);
});
