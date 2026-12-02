import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGroups, groupOf, byGroup, worst, visible } from "../mods/xh-spaces/groups.js";

const file = { groups: ["Hoist", "Apps"], repos: { "hoist-react": "Hoist", toolbox: "Apps", ghost: "Gone" } };
const row = (id, repo, opts = {}) => ({
  w: { id, name: opts.name ?? id, machine: opts.machine ?? null, active: !!opts.active, status: opts.status ?? null },
  g: repo ? { name: repo, linked: !!opts.tree } : null,
  tree: opts.tree ?? null,
});
const ids = (rows) => rows.map((r) => r.w.id);

test("parseGroups: null is empty, wrong shapes throw", () => {
  assert.deepEqual(parseGroups(null), { groups: [], repos: {} });
  assert.deepEqual(parseGroups('{"groups":["A"],"repos":{"x":"A"}}'), { groups: ["A"], repos: { x: "A" } });
  assert.throws(() => parseGroups("[]"));
  assert.throws(() => parseGroups('{"groups":"A","repos":{}}'));
});

test("groupOf: repo name, else space name; unknown group is ungrouped", () => {
  assert.equal(groupOf(row("a", "hoist-react"), file), "Hoist");
  assert.equal(groupOf(row("toolbox", null), file), "Apps");
  assert.equal(groupOf(row("b", "ghost"), file), null);
  assert.equal(groupOf(row("c", "herdr-app"), file), null);
});

test("byGroup: ungrouped first, then file order, worktrees stay under their main", () => {
  const rows = [
    row("tb", "toolbox"),
    row("hr", "hoist-react"), row("hr-wt1", "hoist-react", { tree: "├─" }), row("hr-wt2", "hoist-react", { tree: "└─" }),
    row("herdr", "herdr-app"),
  ];
  assert.deepEqual(ids(byGroup(rows, file)), ["herdr", "hr", "hr-wt1", "hr-wt2", "tb"]);
});

test("byGroup: machine blocks keep their place", () => {
  const rows = [row("tb", "toolbox"), row("herdr", "herdr-app"), row("s-tb", "toolbox", { machine: "studio" }), row("s-herdr", "herdr-app", { machine: "studio" })];
  assert.deepEqual(ids(byGroup(rows, file)), ["herdr", "tb", "s-herdr", "s-tb"]);
});

test("worst: blocked > done > working > idle", () => {
  assert.equal(worst(["idle", "done", "working"]), "done");
  assert.equal(worst(["idle", null, "blocked"]), "blocked");
  assert.equal(worst([null, null]), null);
});

test("visible: headers per group, ungrouped without one", () => {
  const rows = [row("herdr", "herdr-app"), row("hr", "hoist-react", { status: "working" }), row("tb", "toolbox")];
  const items = visible(rows, file, new Set(), "local");
  assert.deepEqual(items.map((i) => (i.kind === "group" ? `#${i.name}:${i.count}` : i.r.w.id)), ["herdr", "#Hoist:1", "hr", "#Apps:1", "tb"]);
  assert.equal(items[1].status, "working");
});

test("visible: a folded group hides its rows but the active one, counts all", () => {
  const rows = [row("hr", "hoist-react", { status: "blocked" }), row("hr-wt", "hoist-react", { tree: "└─", active: true })];
  const items = visible(rows, file, new Set(["g:local:Hoist"]), "local");
  assert.deepEqual(items.map((i) => (i.kind === "group" ? `#${i.name}:${i.count}:${i.folded}` : i.r.w.id)), ["#Hoist:2:true", "hr-wt"]);
  assert.equal(items[0].status, "blocked");
});

test("visible: a folded repo shows +N and its worktrees' worst status", () => {
  const rows = [
    row("hr", "hoist-react"),
    row("w1", "hoist-react", { tree: "├─", status: "idle" }),
    row("w2", "hoist-react", { tree: "└─", status: "done" }),
  ];
  const items = visible(rows, file, new Set(["r:local:hoist-react"]), "local").filter((i) => i.kind === "row");
  assert.deepEqual(items.map((i) => i.r.w.id), ["hr"]);
  assert.deepEqual([items[0].kids, items[0].kidStatus, items[0].folded], [2, "done", true]);
});

test("visible: unfolded repo lists worktrees, kids counted on the main row", () => {
  const rows = [row("hr", "hoist-react"), row("w1", "hoist-react", { tree: "└─" })];
  const items = visible(rows, file, new Set(), "local").filter((i) => i.kind === "row");
  assert.deepEqual(items.map((i) => [i.r.w.id, i.kids, i.folded]), [["hr", 1, false], ["w1", 0, false]]);
});
