import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const driver = resolve("mods/xh-worktree/xh-stack.mjs");
const root = mkdtempSync(join(tmpdir(), "xh-stack-drv-"));
const logFile = join(root, "log.jsonl");
const fake = join(root, "xh-worktree");
// Fake xh-worktree: logs argv as JSON, then acts by repo name.
writeFileSync(
  fake,
  `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(a) + "\\n");
const n = fs.readFileSync(${JSON.stringify(logFile)}, "utf8").trim().split("\\n").length;
const repo = a[a.indexOf("--repo") + 1];
if (repo === "warn") console.error("  WARNING: w");
if (repo === "bad") { console.error("boom"); process.exit(1); }
console.log((process.env.FAKE_WT_ROOT || "/w") + "/" + repo + "/s\\tstudio/t" + n);
`
);
chmodSync(fake, 0o755);

const hcLog = join(root, "hc.jsonl");
const fakeHc = join(root, "hc");
// Fake hc: logs argv as JSON. Exits 9 for send when FAKE_HC_SEND_FAIL=1, 1 for label when FAKE_HC_LABEL_FAIL=1.
writeFileSync(
  fakeHc,
  `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(hcLog)}, JSON.stringify(a) + "\\n");
if (a[0] === "send" && process.env.FAKE_HC_SEND_FAIL === "1") { console.error("blocked"); process.exit(9); }
if (a[0] === "label" && process.env.FAKE_HC_LABEL_FAIL === "1") process.exit(1);
`
);
chmodSync(fakeHc, 0o755);

const coLog = join(root, "co.jsonl");
const fakeCo = join(root, "xh-checkouts");
// Fake xh-checkouts: logs argv as JSON. Fails set for FAKE_CO_FAIL's id.
writeFileSync(
  fakeCo,
  `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(coLog)}, JSON.stringify(a) + "\\n");
if (a[1] === process.env.FAKE_CO_FAIL) { console.error("xh-checkouts: no package there"); process.exit(1); }
`
);
chmodSync(fakeCo, 0o755);

const member = (repo, lead = false, intoSpace = null) => ({ repo, lead, intoSpace, args: ["--repo", repo, "--branch", "s"] });

function run(spec, extraEnv = {}) {
  writeFileSync(logFile, "");
  writeFileSync(hcLog, "");
  writeFileSync(coLog, "");
  const base = { ...process.env };
  delete base.HC_TERMINAL_ID;
  const env = { ...base, XH_WORKTREE_BIN: fake, XH_HC_BIN: fakeHc, XH_CHECKOUTS_BIN: fakeCo, ...extraEnv };
  const r = spawnSync("node", [driver, JSON.stringify(spec)], { env, encoding: "utf8" });
  const calls = readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const co = readFileSync(coLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const hc = readFileSync(hcLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { ...r, calls, hc, co };
}
const val = (c, flag) => c[c.indexOf(flag) + 1];

test("helpers first, lead last, with flags and briefing", () => {
  const spec = { stack: "s", brief: "do it", open: ["--open-from", "c1", "--open-as", "studio"], members: [member("a", true, "s7"), member("b"), member("c")] };
  const r = run(spec);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls.map((c) => val(c, "--repo")), ["b", "c", "a"]);
  const [b, , a] = r.calls;
  assert.deepEqual(b.slice(0, 5), ["--open", "--claude", "--stay", "--print", "--name"]);
  assert.equal(val(b, "--name"), "s-b");
  assert.ok(!b.includes("--into-space"));
  assert.ok(b.includes("--no-focus") && !a.includes("--no-focus"));
  assert.equal(val(a, "--into-space"), "s7");
  assert.equal(val(a, "--open-from"), "c1");
  assert.equal(val(a, "--open-as"), "studio");
  const task = val(a, "--task");
  assert.ok(task.includes("s-b") && task.includes("/w/b/s") && task.includes("t1"));
  assert.ok(task.includes("t2") && !task.includes("studio/t2"));
  assert.ok(task.includes("do it"));
  assert.match(val(b, "--task"), /coordinator is the Claude session s-a/);
});

test("a failure stops the run and says rerun resumes", () => {
  const r = run({ stack: "s", brief: "", open: [], members: [member("a", true), member("b"), member("bad")] });
  assert.equal(r.status, 1);
  assert.deepEqual(r.calls.map((c) => val(c, "--repo")), ["b", "bad"]);
  assert.match(r.stderr + r.stdout, /bad/);
  assert.match(r.stderr + r.stdout, /same stack again resumes/);
});

test("warnings are echoed and the run still succeeds", () => {
  const r = run({ stack: "s", brief: "", open: [], members: [member("a", true), member("warn")] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /WARNING: w/);
  assert.equal(r.calls.length, 2);
});

const joinSpec = (address = "studio/t7") => ({
  stack: "s",
  brief: "",
  open: [],
  join: { lead: { name: "s-a", repo: "a", address } },
  members: [member("b", true), member("c")],
});

test("new stack tags each member with stack, repo and role", () => {
  const r = run({ stack: "s", brief: "", open: [], members: [member("a", true), member("b")] });
  assert.equal(r.status, 0, r.stderr);
  const labels = r.hc.filter((c) => c[0] === "label");
  assert.deepEqual(labels, [
    ["label", "t1", "xh.stack=s", "xh.stack.repo=b", "xh.stack.role=helper"],
    ["label", "t2", "xh.stack=s", "xh.stack.repo=a", "xh.stack.role=lead"],
  ]);
  assert.ok(!r.hc.some((c) => c[0] === "send"));
});

test("join sends helpers to an existing lead and notes it once", () => {
  const r = run(joinSpec());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls.map((c) => val(c, "--repo")), ["b", "c"]);
  for (const c of r.calls) assert.match(val(c, "--task"), /s-a, in the a repo, hc terminal t7\./);
  const labels = r.hc.filter((c) => c[0] === "label");
  assert.equal(labels.length, 2);
  for (const l of labels) assert.equal(l[4], "xh.stack.role=helper");
  const sends = r.hc.filter((c) => c[0] === "send");
  assert.equal(sends.length, 1);
  assert.equal(sends[0][1], "t7");
  assert.ok(sends[0][2].includes("s-b") && sends[0][2].includes("s-c"));
  assert.match(r.stdout, /xh-stack: added 2 helpers to s\./);
});

test("join tags the stack's untagged members before it starts new agents", () => {
  const spec = joinSpec();
  spec.join.members = [
    { address: "studio/t5", repo: "x", role: "helper" },
    { address: "t7", repo: "a", role: "lead" },
  ];
  const r = run(spec);
  assert.equal(r.status, 0, r.stderr);
  const labels = r.hc.filter((c) => c[0] === "label");
  assert.deepEqual(labels.slice(0, 2), [
    ["label", "t5", "xh.stack=s", "xh.stack.repo=x", "xh.stack.role=helper"],
    ["label", "t7", "xh.stack=s", "xh.stack.repo=a", "xh.stack.role=lead"],
  ]);
  assert.equal(labels.length, 4);
  // Labels only: the old members are not sent anything but the lead's one note.
  assert.deepEqual(r.hc.filter((c) => c[0] === "send").map((c) => c[1]), ["t7"]);
});

test("join with a failed member label warns with its exit code", () => {
  const spec = joinSpec();
  spec.join.members = [{ address: "t5", repo: "x", role: "helper" }];
  const r = run(spec, { FAKE_HC_LABEL_FAIL: "1", HC_TERMINAL_ID: "t99" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /WARNING: could not tag x \(exit 1\)/);
  assert.ok(!r.hc.some((c) => c[0] === "kill"));
});

test("join with no new helpers sends no note", () => {
  const r = run({ ...joinSpec(), members: [] });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.hc.some((c) => c[0] === "send"));
  assert.match(r.stdout, /added 0 helpers/);
});

test("join with a failed send still exits 0, prints the note and keeps the tab", () => {
  const r = run(joinSpec(), { FAKE_HC_SEND_FAIL: "1", HC_TERMINAL_ID: "t99" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("s-b") && r.stdout.includes("s-c"));
  assert.match(r.stdout, /\(exit 9\)/);
  assert.match(r.stdout, /paste/i);
  assert.ok(!r.hc.some((c) => c[0] === "kill"));
});

test("join with no lead address prints the note, sends nothing and keeps the tab", () => {
  const r = run(joinSpec(null), { HC_TERMINAL_ID: "t99" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.hc.some((c) => c[0] === "send"));
  assert.ok(r.stdout.includes("s-b") && r.stdout.includes("s-c"));
  assert.match(r.stdout, /paste/i);
  assert.ok(!r.hc.some((c) => c[0] === "kill"));
  for (const c of r.calls) assert.ok(!val(c, "--task").includes("hc terminal"));
});

test("a failed label warns and keeps the tab open", () => {
  const r = run({ stack: "s", brief: "", open: [], members: [member("a", true)] }, { FAKE_HC_LABEL_FAIL: "1", HC_TERMINAL_ID: "t99" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /WARNING: could not tag a \(exit 1\)/);
  assert.ok(!r.hc.some((c) => c[0] === "kill"));
});

test("a clean run kills its own tab", () => {
  const r = run({ stack: "s", brief: "", open: [], members: [member("a", true)] }, { HC_TERMINAL_ID: "t99" });
  assert.deepEqual(r.hc.filter((c) => c[0] === "kill"), [["kill", "t99"]]);
});

// Worktrees on disk: an app that uses hoist-react and chat-kit, its libraries, and an unrelated package.
const wt = join(root, "wt");
const put = (repo, file, text = "{}") => {
  mkdirSync(join(wt, repo, "s", file, ".."), { recursive: true });
  writeFileSync(join(wt, repo, "s", file), text);
};
put("toolbox", "build.gradle", "");
put("toolbox", "client-app/package.json", JSON.stringify({ dependencies: { "@xh/hoist": "1", "@xh/hoist-chat-kit": "1" } }));
put("hoist-react", "package.json", JSON.stringify({ name: "@xh/hoist" }));
put("hoist-core", "build.gradle", "");
put("hoist-chat-kit", "package.json", JSON.stringify({ name: "@xh/hoist-chat-kit" }));
put("hoist-ai", "package.json", JSON.stringify({ name: "hoist-ai" }));

test("an app worktree builds against the stack's library worktrees", () => {
  const spec = { stack: "s", brief: "", open: [], members: ["hoist-react", "toolbox", "hoist-core", "hoist-chat-kit", "hoist-ai"].map((r, i) => member(r, i === 1)) };
  const r = run(spec, { FAKE_WT_ROOT: wt });
  assert.equal(r.status, 0, r.stderr);
  const app = join(wt, "toolbox", "s");
  const set = (id, repo) => ["set", id, join(wt, repo, "s"), "--dir", app];
  // Helpers first (react, core, chat-kit, ai), then the lead app pairs with each library.
  assert.deepEqual(r.co, [set("@xh/hoist", "hoist-react"), set("hoist-core", "hoist-core"), set("@xh/hoist-chat-kit", "hoist-chat-kit")]);
  assert.match(r.stdout, /toolbox builds against hoist-react/);
});

test("a library worktree builds against the stack's worktree of a library it uses", () => {
  put("chat-kit2", "package.json", JSON.stringify({ name: "@xh/hoist-chat-kit", peerDependencies: { "@xh/hoist": "*" } }));
  // The user is made first, then the library: pairing works in both directions.
  const spec = { stack: "s", brief: "", open: [], members: [member("chat-kit2", true), member("hoist-react"), member("hoist-core")] };
  const r = run(spec, { FAKE_WT_ROOT: wt });
  assert.equal(r.status, 0, r.stderr);
  // hoist-core pairs with apps only.
  assert.deepEqual(r.co, [["set", "@xh/hoist", join(wt, "hoist-react", "s"), "--dir", join(wt, "chat-kit2", "s")]]);
  assert.match(r.stdout, /chat-kit2 builds against hoist-react/);
});

test("join pairs the new members and tells the lead which pairs it set", () => {
  const spec = { ...joinSpec(), members: [member("toolbox"), member("hoist-react")] };
  const r = run(spec, { FAKE_WT_ROOT: wt });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.co.length, 1);
  const note = r.hc.find((c) => c[0] === "send")[2];
  assert.match(note, /Already paired: toolbox builds against hoist-react\./);
  assert.match(note, /xh-checkouts set/);
});

test("a failed checkouts set warns and keeps the tab", () => {
  const spec = { stack: "s", brief: "", open: [], members: [member("toolbox", true), member("hoist-react")] };
  const r = run(spec, { FAKE_WT_ROOT: wt, FAKE_CO_FAIL: "@xh/hoist", HC_TERMINAL_ID: "t99" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /WARNING: toolbox could not build against hoist-react: no package there/);
  assert.ok(!r.hc.some((c) => c[0] === "kill"));
});
