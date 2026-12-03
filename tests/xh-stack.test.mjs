import { test } from "node:test";
import assert from "node:assert/strict";
import {
  repoRows, memberStatus, memberArgs, tick, setLead, sessionName, stackKey,
  helperMessage, leadMessage, stackMembers, joinMessage, onMachine, memberLead, leadless, untagged, withMembers, bareAddress, teardownTargets, checkoutId, CHECKOUTS_LINE,
} from "../mods/xh-worktree/stack-model.js";

test("repoRows orders recent repos first and prefers the main checkout space", () => {
  const spaceList = [
    { id: "s1", machine: null, tabs: [{ id: "a1" }] },
    { id: "s2", machine: null, tabs: [{ id: "b1" }, { id: "b2" }] },
    { id: "s3", machine: null, tabs: [{ id: "c1" }] },
    { id: "s4", machine: null, tabs: [{ id: "d1" }] },
    { id: "s5", machine: "studio", tabs: [{ id: "e1" }] },
  ];
  const spaceRepos = {
    s1: { repo: "hoist-react", main: "/r/hoist-react", linked: true },
    s2: { repo: "hoist-react", main: "/r/hoist-react", linked: false },
    s3: { repo: "toolbox", main: "/r/toolbox", linked: false },
    s4: { repo: "hoist-core", main: "/r/hoist-core", linked: false },
    s5: { repo: "remote-only", main: "/r/remote", linked: false },
  };
  const rows = repoRows(spaceList, spaceRepos, ["x9", "c1"], null);
  assert.deepEqual(rows, [
    { repo: "toolbox", space: "s3" },
    { repo: "hoist-core", space: "s4" },
    { repo: "hoist-react", space: "s2" },
  ]);
  assert.deepEqual(repoRows(spaceList, spaceRepos, [], "studio"), [
    { repo: "remote-only", space: "s5" },
  ]);
});

test("repoRows falls back to the first space when all are linked", () => {
  const spaceList = [
    { id: "s1", machine: null, tabs: [] },
    { id: "s2", machine: null, tabs: [] },
  ];
  const spaceRepos = {
    s1: { repo: "app", main: "/r/app", linked: true },
    s2: { repo: "app", main: "/r/app", linked: true },
  };
  assert.deepEqual(repoRows(spaceList, spaceRepos, [], null), [{ repo: "app", space: "s1" }]);
});

const list = [
  { path: "/r/hoist-react", branch: "develop", main: true },
  { path: "/w/hoist-react/chart-spike", branch: "chart-spike", main: false },
];

test("memberStatus", () => {
  const branches = new Set(["develop", "chart-spike", "grid-fix"]);
  assert.deepEqual(memberStatus(list, branches, "chart-spike"), {
    kind: "worktree", path: "/w/hoist-react/chart-spike",
  });
  assert.deepEqual(memberStatus(list, branches, "grid-fix"), { kind: "branch" });
  assert.deepEqual(memberStatus(list, branches, "nope"), { kind: "new" });
  assert.deepEqual(memberStatus(list, branches, "develop"), { kind: "branch" });
});

test("memberArgs", () => {
  const wt = { kind: "worktree", path: "/w/hoist-react/chart-spike" };
  assert.deepEqual(memberArgs("/r/hoist-react", "chart-spike", "develop", wt), [
    "--repo", "/r/hoist-react", "--branch", "chart-spike",
    "--existing-branch", "--dest", "/w/hoist-react/chart-spike",
  ]);
  assert.deepEqual(memberArgs("/r/x", "b", "develop", { kind: "branch" }), [
    "--repo", "/r/x", "--branch", "b", "--existing-branch",
  ]);
  assert.deepEqual(memberArgs("/r/x", "b", "release", { kind: "new" }), [
    "--repo", "/r/x", "--branch", "b", "--base", "release",
  ]);
  assert.deepEqual(memberArgs("/r/x", "b", "", { kind: "new" }), ["--repo", "/r/x", "--branch", "b"]);
});

test("tick and setLead", () => {
  let sel = { ticked: [], lead: null };
  const start = sel;
  for (const r of ["a", "b", "c"]) sel = tick(sel, r);
  assert.deepEqual(sel, { ticked: ["a", "b", "c"], lead: "a" });
  assert.deepEqual(start, { ticked: [], lead: null });
  assert.deepEqual(tick(sel, "a"), { ticked: ["b", "c"], lead: "b" });
  assert.deepEqual(tick(sel, "b"), { ticked: ["a", "c"], lead: "a" });
  assert.deepEqual(setLead(sel, "c").lead, "c");
  assert.equal(setLead(sel, "z").lead, "a");
  assert.deepEqual(tick({ ticked: ["a"], lead: "a" }, "a"), { ticked: [], lead: null });
});

test("sessionName", () => {
  assert.equal(sessionName("feat/chart", "hoist-react"), "feat-chart-hoist-react");
  assert.equal(sessionName("a  b", "r"), "a-b-r");
});

test("stackKey ignores tick order", () => {
  const a = stackKey({ name: "n", base: "develop", ticked: ["b", "a"], lead: "a" });
  const b = stackKey({ name: "n", base: "develop", ticked: ["a", "b"], lead: "a" });
  assert.equal(a, b);
});

test("stackKey changes with the running stack's members", () => {
  const base = { name: "n", base: null, ticked: ["c"], lead: "a" };
  assert.equal(stackKey({ ...base, join: ["b", "a"] }), stackKey({ ...base, join: ["a", "b"] }));
  assert.notEqual(stackKey({ ...base, join: ["a"] }), stackKey({ ...base, join: ["a", "b"] }));
  assert.notEqual(stackKey(base), stackKey({ ...base, join: ["a"] }));
});

test("helperMessage", () => {
  const m = helperMessage({ stack: "chart-spike", repo: "hoist-react",
    lead: { name: "chart-spike-toolbox", repo: "toolbox" } });
  assert.match(m, /chart-spike/);
  assert.match(m, /hoist-react/);
  assert.match(m, /chart-spike-toolbox/);
  assert.match(m, /stand by/i);
  assert.ok(!m.includes("hc terminal"));
  assert.ok(!m.includes("\u2014"));
});

test("helperMessage with the lead's address", () => {
  const m = helperMessage({ stack: "s", repo: "b", lead: { name: "s-a", repo: "a", address: "t7" } });
  assert.match(m, /s-a, in the a repo, hc terminal t7\./);
  const none = helperMessage({ stack: "s", repo: "b", lead: { name: "s-a", repo: "a", address: null } });
  assert.match(none, /The user talks mainly to the coordinator/);
  assert.match(none, /in the a repo\./);
  assert.ok(!none.includes("hc terminal"));
});

const helpers = [
  { name: "chart-spike-hoist-react", repo: "hoist-react", path: "/w/hoist-react/chart-spike", address: "t12" },
  { name: "chart-spike-hoist-core", repo: "hoist-core", path: "/w/hoist-core/chart-spike", address: "t13" },
];

test("leadMessage with a brief", () => {
  const m = leadMessage({ stack: "chart-spike", repo: "toolbox", helpers, brief: "Fix the grid" });
  for (const h of helpers)
    for (const v of [h.name, h.repo, h.path, h.address]) assert.ok(m.includes(v), v);
  assert.match(m, /hc send/);
  assert.ok(m.endsWith("Fix the grid"));
  assert.ok(!m.includes("`"));
  assert.ok(!m.includes("\u2014"));
});

test("leadMessage without a brief or helpers", () => {
  const m = leadMessage({ stack: "s", repo: "toolbox", helpers, brief: "  " });
  assert.match(m, /ready/);
  assert.match(m, /wait for the user/);
  const solo = leadMessage({ stack: "s", repo: "toolbox", helpers: [], brief: "" });
  assert.ok(!/hc send/.test(solo));
  assert.match(solo, /no helpers/i);
  assert.ok(!solo.includes("\u2014"));
});

test("stackMembers returns live tagged terminals with roles", () => {
  const list = [
    { address: "t1", state: "live", labels: { "xh.stack": "review-focus", "xh.stack.repo": "hoist-react", "xh.stack.role": "lead", "xh.tab-name": "my-rename" } },
    { address: "t2", state: "live", labels: { "xh.stack": "review-focus", "xh.stack.repo": "toolbox", "xh.stack.role": "helper" } },
    { address: "t3", state: "live", labels: { "xh.tab-name": "merge-select-hoist-chat-kit" } },
    { address: "t4", state: "finished", labels: { "xh.stack": "review-focus", "xh.stack.repo": "hoist-core", "xh.stack.role": "helper" } },
  ];
  assert.deepEqual(stackMembers(list, "review-focus", ["hoist-react", "toolbox", "hoist-chat-kit"]), [
    { repo: "hoist-react", role: "lead", address: "t1", session: "my-rename" },
    { repo: "toolbox", role: "helper", address: "t2", session: "review-focus-toolbox" },
  ]);
});

test("stackMembers falls back to tab names when none are tagged", () => {
  const list = [
    { address: "t3", state: "live", labels: { "xh.tab-name": "merge-select-hoist-chat-kit" } },
    { address: "t5", state: "live", labels: { "xh.tab-name": "merge-select-other" } },
  ];
  assert.deepEqual(stackMembers(list, "merge-select", ["hoist-chat-kit", "toolbox"]), [
    { repo: "hoist-chat-kit", role: null, address: "t3", session: "merge-select-hoist-chat-kit" },
  ]);
});

test("joinMessage names the stack and each helper", () => {
  const msg = joinMessage({
    stack: "review-focus",
    helpers: [{ name: "review-focus-toolbox", repo: "toolbox", path: "/w/toolbox/review-focus", address: "t9" }],
  });
  for (const s of ["review-focus", "review-focus-toolbox", "toolbox", "/w/toolbox/review-focus", "t9"]) {
    assert.ok(msg.includes(s), s);
  }
  assert.ok(!msg.includes("`"));
  assert.ok(!msg.includes("\u2014"));
});

test("onMachine keeps one machine's terminals", () => {
  const list = [{ address: "t1" }, { address: "studio/t5" }, { address: "vps/t2" }, { address: "t9" }];
  assert.deepEqual(onMachine(list, null).map((t) => t.address), ["t1", "t9"]);
  assert.deepEqual(onMachine(list, "studio").map((t) => t.address), ["studio/t5"]);
  assert.deepEqual(onMachine(list, "stud"), []);
});

test("memberLead prefers the tagged lead, then the pick, else none", () => {
  const tagged = [{ repo: "a", role: "helper" }, { repo: "b", role: "lead" }];
  assert.equal(memberLead(tagged, "a").repo, "b");
  const plain = [{ repo: "a", role: null }, { repo: "b", role: null }];
  assert.equal(memberLead(plain, "b").repo, "b");
  assert.equal(memberLead(plain, "gone"), null);
  assert.equal(memberLead(plain, null), null);
  assert.equal(memberLead([], "a"), null);
});

test("leadless: tagged members without a tagged lead", () => {
  assert.equal(leadless([{ repo: "a", role: "helper" }, { repo: "b", role: "helper" }]), true);
  assert.equal(leadless([{ repo: "a", role: "helper" }, { repo: "b", role: "lead" }]), false);
  assert.equal(leadless([{ repo: "a", role: null }]), false);
  assert.equal(leadless([]), false);
});

test("untagged lists members to tag, with the lead's role and bare addresses", () => {
  const members = [
    { repo: "a", role: null, address: "studio/t1" },
    { repo: "b", role: null, address: "studio/t2" },
    { repo: "c", role: "helper", address: "studio/t3" },
  ];
  assert.deepEqual(untagged(members, members[1]), [
    { address: "t1", repo: "a", role: "helper" },
    { address: "t2", repo: "b", role: "lead" },
  ]);
});

test("stackMembers skips bad tags, keeps the first per repo and handles missing labels", () => {
  const list = [
    { address: "t0", state: "live" },
    { address: "t1", state: "live", labels: { "xh.stack": "s", "xh.stack.role": "helper" } },
    { address: "t2", state: "live", labels: { "xh.stack": "s", "xh.stack.repo": "a", "xh.stack.role": "lead" } },
    { address: "t3", state: "live", labels: { "xh.stack": "s", "xh.stack.repo": "a", "xh.stack.role": "helper" } },
  ];
  assert.deepEqual(stackMembers(list, "s", ["a"]), [{ repo: "a", role: "lead", address: "t2", session: "s-a" }]);
  // Fallback by tab name: a terminal with no labels is skipped, the first per repo wins.
  const plain = [
    { address: "t4", state: "live" },
    { address: "t5", state: "live", labels: { "xh.tab-name": "s-a" } },
    { address: "t6", state: "live", labels: { "xh.tab-name": "s-a" } },
  ];
  assert.deepEqual(stackMembers(plain, "s", ["a"]), [{ repo: "a", role: null, address: "t5", session: "s-a" }]);
});

test("stackMembers finds every member after two joins to an untagged stack", () => {
  const repos = ["hoist-react", "toolbox", "hoist-chat-kit", "hoist-core", "jobsite"];
  // An untagged stack: found by tab name, no lead until one is picked.
  const tabs = [
    { address: "t1", state: "live", labels: { "xh.tab-name": "ms-hoist-react" } },
    { address: "t2", state: "live", labels: { "xh.tab-name": "ms-toolbox" } },
    { address: "t3", state: "live", labels: { "xh.tab-name": "ms-hoist-chat-kit" } },
  ];
  const first = stackMembers(tabs, "ms", repos);
  assert.equal(first.length, 3);
  assert.equal(memberLead(first, null), null);
  const lead = memberLead(first, "toolbox");
  // First join: the driver tags the old members (join.members) and the new helper.
  const tag = (t, repo, role) => ({ ...t, labels: { ...t.labels, "xh.stack": "ms", "xh.stack.repo": repo, "xh.stack.role": role } });
  const byAddr = Object.fromEntries(untagged(first, lead).map((x) => [x.address, x]));
  let list = tabs.map((t) => tag(t, byAddr[t.address].repo, byAddr[t.address].role));
  list.push(tag({ address: "t4", state: "live", labels: { "xh.tab-name": "ms-hoist-core" } }, "hoist-core", "helper"));
  const second = stackMembers(list, "ms", repos);
  assert.deepEqual(second.map((x) => x.repo), ["hoist-react", "toolbox", "hoist-chat-kit", "hoist-core"]);
  assert.equal(memberLead(second, null).repo, "toolbox");
  assert.deepEqual(untagged(second, memberLead(second, null)), []);
  // Second join: one more helper. All five are found, the lead is unchanged.
  list.push(tag({ address: "t5", state: "live", labels: {} }, "jobsite", "helper"));
  const third = stackMembers(list, "ms", repos);
  assert.equal(third.length, 5);
  assert.equal(memberLead(third, null).repo, "toolbox");
  assert.equal(leadless(third), false);
});

test("withMembers adds rows for members without one", () => {
  const rows = [{ repo: "a", space: "s1" }, { repo: "b", space: "s2" }];
  assert.deepEqual(withMembers(rows, [{ repo: "b" }, { repo: "c" }]), [...rows, { repo: "c", space: null }]);
  assert.deepEqual(withMembers(rows, []), rows);
});

test("bareAddress drops the machine prefix", () => {
  assert.equal(bareAddress("studio/t5"), "t5");
  assert.equal(bareAddress("t5"), "t5");
  assert.equal(bareAddress(null), "");
});

test("teardownTargets returns the linked checkout on the name", () => {
  const list = [
    { path: "/r/app", branch: "develop", main: true },
    { path: "/r/app-worktrees/fix", branch: "fix", main: false },
  ];
  assert.deepEqual(teardownTargets(list, "fix"), [{ path: "/r/app-worktrees/fix", branch: "fix" }]);
});

test("teardownTargets ignores a main checkout on the name", () => {
  const list = [{ path: "/r/app", branch: "fix", main: true }];
  assert.deepEqual(teardownTargets(list, "fix"), []);
});

test("teardownTargets ignores other branches and detached checkouts", () => {
  const list = [
    { path: "/r/app", branch: "develop", main: true },
    { path: "/r/app-worktrees/other", branch: "other", main: false },
    { path: "/r/app-worktrees/detached", branch: null, main: false },
  ];
  assert.deepEqual(teardownTargets(list, "fix"), []);
});

test("teardownTargets of an empty list is empty", () => {
  assert.deepEqual(teardownTargets([], "fix"), []);
  assert.deepEqual(teardownTargets(undefined, "fix"), []);
});

const app = { repo: "toolbox", app: true, gradle: true, name: null, uses: ["@xh/hoist", "@xh/hoist-chat-kit"] };
const react = { repo: "hoist-react", app: false, gradle: false, name: "@xh/hoist", uses: ["@xh/hoist-dev-utils"] };
const core = { repo: "hoist-core", app: false, gradle: true, name: null, uses: [] };
const chat = { repo: "hoist-chat-kit", app: false, gradle: false, name: "@xh/hoist-chat-kit", uses: ["@xh/hoist"] };

test("checkoutId pairs a user with a package it uses", () => {
  assert.equal(checkoutId(app, react), "@xh/hoist");
  assert.equal(checkoutId(app, chat), "@xh/hoist-chat-kit");
  assert.equal(checkoutId(chat, react), "@xh/hoist");
});

test("checkoutId pairs hoist-core with apps only", () => {
  assert.equal(checkoutId(app, core), "hoist-core");
  assert.equal(checkoutId(chat, core), null);
});

test("checkoutId never pairs against an app, itself or an unused package", () => {
  assert.equal(checkoutId(react, app), null);
  assert.equal(checkoutId(react, chat), null);
  assert.equal(checkoutId(react, react), null);
  assert.equal(checkoutId(app, { repo: "other", app: false, gradle: true, name: null, uses: [] }), null);
});

test("every first message mentions pairs and servers", () => {
  const h = helperMessage({ stack: "s", repo: "b", lead: { name: "s-a", repo: "a" } });
  const l = leadMessage({ stack: "s", repo: "a", helpers, brief: "go" });
  for (const m of [h, l]) assert.ok(m.includes(CHECKOUTS_LINE));
  assert.ok(l.endsWith("go"));
  assert.ok(!CHECKOUTS_LINE.includes("`") && !CHECKOUTS_LINE.includes("\u2014"));
});

test("joinMessage asks the lead to pair, and lists pairs already set", () => {
  const h = [{ name: "s-b", repo: "b", path: "/w/b/s", address: "t9" }];
  const plain = joinMessage({ stack: "s", helpers: h });
  assert.match(plain, /xh-checkouts set/);
  assert.match(plain, /xh-server restart/);
  assert.ok(!plain.includes("Already paired"));
  const paired = joinMessage({ stack: "s", helpers: h, paired: [{ user: "toolbox", lib: "b" }] });
  assert.match(paired, /Already paired: toolbox builds against b\./);
  assert.ok(!paired.includes("\u2014"));
});
