import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  stacksToShow, isInline, inRecord, needsRestart, crashed, serversByOwner, serverName, lanUrls,
} from "../mods/xh-servers/servers.js";

const proc = (o = {}) => ({
  state: "stopped", port: null, pid: null, external: false, startedAt: null, exitCode: null,
  stoppedByRequest: false, log: null, env: {}, checkouts: [], owner: null, ...o,
});
const stack = (o = {}) => ({
  root: "/dev/toolbox", app: "toolbox", name: "toolbox", orphan: false, agentLoginAvailable: false,
  record: [], recordProblem: null, defaults: {}, rsbuild: proc(), grails: proc({ agentLogin: null }), ...o,
});
const hr = { id: "@xh/hoist", path: "/dev/hoist-react", branch: "develop" };
const hc = { id: "io.xh:hoist-core", path: "/dev/hoist-core", branch: "develop" };
const kit = { id: "@xh/hoist-chat-kit", path: "/dev/hoist-chat-kit", branch: "main" };

test("stacksToShow: this folder's stack first, then others with something up", () => {
  const mine = stack({ root: "/a" });
  const up = stack({ root: "/b", grails: proc({ state: "running" }) });
  const down = stack({ root: "/c" });
  assert.deepEqual(stacksToShow({ root: "/a", stacks: [up, down, mine] }), [mine, up]);
  assert.deepEqual(stacksToShow({ root: null, stacks: [up, down] }), [up]);
  assert.deepEqual(stacksToShow(null), []);
});

test("isInline: any local checkout the process started with", () => {
  const s = stack({ record: [hc], rsbuild: proc({ state: "running", checkouts: [kit] }) });
  assert.equal(isInline(s, "rsbuild"), true);
  assert.equal(isInline(s, "grails"), false);
});

test("inRecord: the record lists that id", () => {
  const s = stack({ record: [hc, kit] });
  assert.equal(inRecord(s, "io.xh:hoist-core"), true);
  assert.equal(inRecord(s, "@xh/hoist"), false);
});

test("needsRestart: a running process whose checkouts differ from the record", () => {
  // In step: same ids and paths, order and trailing slash don't matter.
  const inStep = stack({
    record: [kit, { ...hr, path: "/dev/hoist-react/" }, hc],
    rsbuild: proc({ state: "running", checkouts: [hr, kit] }),
    grails: proc({ state: "starting", checkouts: [hc] }),
  });
  assert.equal(needsRestart(inStep, "rsbuild"), false);
  assert.equal(needsRestart(inStep, "grails"), false);
  // hoist-react added to the record: only rsbuild needs a restart.
  const added = stack({ record: [hr], rsbuild: proc({ state: "running" }), grails: proc({ state: "running" }) });
  assert.equal(needsRestart(added, "rsbuild"), true);
  assert.equal(needsRestart(added, "grails"), false);
  // Removed from the record, or moved to another path.
  assert.equal(needsRestart(stack({ grails: proc({ state: "running", checkouts: [hc] }) }), "grails"), true);
  const moved = stack({ record: [{ ...hr, path: "/dev/hoist-react-worktrees/x" }], rsbuild: proc({ state: "running", checkouts: [hr] }) });
  assert.equal(needsRestart(moved, "rsbuild"), true);
  // Stopped and external servers never do.
  assert.equal(needsRestart(stack({ record: [hr] }), "rsbuild"), false);
  assert.equal(needsRestart(stack({ record: [hr], rsbuild: proc({ state: "running", external: true }) }), "rsbuild"), false);
});

test("crashed: stopped with a failing exit nobody asked for", () => {
  assert.equal(crashed(proc({ exitCode: 1 })), true);
  assert.equal(crashed(proc({ exitCode: 143, stoppedByRequest: true })), false);
  assert.equal(crashed(proc({ exitCode: 0 })), false);
  assert.equal(crashed(proc({ state: "running", exitCode: 1 })), false);
  assert.equal(crashed(proc()), false);
});

test("serversByOwner: live or crashed servers, grouped by owner", () => {
  const a = stack({ rsbuild: proc({ state: "running", port: 3000, owner: "t1" }), grails: proc({ state: "stopped", owner: "t1", agentLogin: null }) });
  const b = stack({ root: "/b", app: "jobsite", rsbuild: proc({ state: "stopped", exitCode: 1, owner: "t2" }), grails: proc({ state: "running", agentLogin: null }) });
  const m = serversByOwner({ stacks: [a, b] });
  assert.deepEqual([...m.keys()].sort(), ["t1", "t2"]);
  assert.deepEqual(m.get("t1").map((x) => x.proc), ["rsbuild"]);
  assert.equal(m.get("t2")[0].stack, b);
  assert.equal(serversByOwner(null).size, 0);
});

test("serversByOwner: a remote machine's owners carry its prefix", () => {
  const a = stack({ rsbuild: proc({ state: "running", port: 3000, owner: "t1" }), grails: proc({ state: "running", owner: "studio/t9", agentLogin: null }) });
  const m = serversByOwner({ machine: "studio", stacks: [a] });
  assert.deepEqual([...m.keys()].sort(), ["studio/t1", "studio/t9"]);
  assert.deepEqual([...serversByOwner({ machine: null, stacks: [a] }).keys()].sort(), ["studio/t9", "t1"]);
});

test("serverName: app, process and port", () => {
  assert.equal(serverName(stack(), "grails"), "toolbox-grails");
  assert.equal(serverName(stack({ rsbuild: proc({ port: 3002 }) }), "rsbuild"), "toolbox-rsbuild-3002");
});

test("lanUrls: null unless Rsbuild runs with --lan", () => {
  assert.equal(lanUrls(stack()), null); // an older CLI has no lanUrls
  assert.equal(lanUrls(stack({ rsbuild: proc({ state: "running", lanUrls: null }) })), null);
  // On, but this machine has no network address.
  assert.deepEqual(lanUrls(stack({ rsbuild: proc({ state: "running", lanUrls: [] }) })), []);
});

test("lanUrls: LAN addresses first, then Tailscale, then networks this machine hosts", () => {
  const urls = ["http://192.168.64.1:3002", "http://100.115.1.95:3002", "http://10.0.0.21:3002", "http://10.0.0.22:3002"];
  const s = stack({ rsbuild: proc({ state: "running", lanUrls: urls }) });
  assert.deepEqual(lanUrls(s), [urls[2], urls[3], urls[1], urls[0]]);
  // 100.x outside 100.64.0.0/10 is an ordinary address.
  const t = stack({ rsbuild: proc({ state: "running", lanUrls: ["http://100.64.0.9:3000", "http://100.20.0.9:3000"] }) });
  assert.deepEqual(lanUrls(t), ["http://100.20.0.9:3000", "http://100.64.0.9:3000"]);
});

test("xh-agents holds an exact copy of servers.js", () => {
  const master = readFileSync(new URL("../mods/xh-servers/servers.js", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../mods/xh-agents/servers.js", import.meta.url), "utf8");
  assert.equal(copy, master);
});
