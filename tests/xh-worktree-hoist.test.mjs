import { test } from "node:test";
import assert from "node:assert/strict";
import { upServers, serversNote, xhServerWhy } from "../mods/xh-worktree/hoist.js";

const proc = (state) => ({ state });
const status = (root, stacks) => JSON.stringify({ version: 1, root, stacks });
const stack = (root, rsbuild, grails) => ({ root, rsbuild: proc(rsbuild), grails: proc(grails) });

test("upServers lists the running servers of the app at top", () => {
  const out = status("/w/app/s", [stack("/w/app/s", "running", "starting")]);
  assert.deepEqual(upServers(out, "/w/app/s"), ["rsbuild", "grails"]);
  assert.deepEqual(upServers(status("/w/app/s", [stack("/w/app/s", "stopped", "running")]), "/w/app/s/"), ["grails"]);
  assert.deepEqual(upServers(status("/w/app/s", [stack("/w/app/s", "stopped", "stopped")]), "/w/app/s"), []);
});

test("upServers ignores other apps' stacks", () => {
  // A folder that is no app: status lists running stacks elsewhere with a null root.
  assert.deepEqual(upServers(status(null, [stack("/w/other", "running", "running")]), "/w/lib/s"), []);
  // xh-server found an app above top: never act on it.
  assert.deepEqual(upServers(status("/w/app", [stack("/w/app", "running", "running")]), "/w/app/sub"), []);
});

test("upServers skips login shell noise before the JSON", () => {
  const out = `\u001b]0;title\u0007[ERROR]: gitstatus failed\n${status("/a", [stack("/a", "running", "stopped")])}`;
  assert.deepEqual(upServers(out, "/a"), ["rsbuild"]);
  assert.deepEqual(upServers("no json", "/a"), []);
});

test("serversNote and xhServerWhy", () => {
  assert.equal(serversNote([]), "");
  assert.equal(serversNote(["rsbuild", "grails"]), "Its dev servers (Rsbuild, Grails) stop too.");
  assert.equal(xhServerWhy({ code: 1, stderr: "zsh noise\nxh-server: grails did not stop\n" }), "grails did not stop");
  assert.equal(xhServerWhy({ code: 2, stderr: "", stdout: "" }), "exit 2");
});
