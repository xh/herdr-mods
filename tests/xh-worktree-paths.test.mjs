import { test } from "node:test";
import assert from "node:assert/strict";
import { helperDir, helperNode, parseConfig } from "../mods/xh-worktree/paths.js";

const APP = "/Users/me/.config/herdr-app";

test("helperDir: local runs from the app's own mod folder", () => {
  assert.equal(helperDir(null, "/Users/me", {}, APP), `${APP}/mods/xh-worktree`);
  assert.equal(helperDir(null, "/Users/me", { remoteDir: "/x" }, APP), `${APP}/mods/xh-worktree`);
});

test("helperDir: another machine defaults to ~/.local/share/herdr-mods/xh-worktree there", () => {
  assert.equal(helperDir("box", "/home/dev", {}, APP), "/home/dev/.local/share/herdr-mods/xh-worktree");
});

test("helperDir: remoteDir overrides, with a leading ~ expanded", () => {
  assert.equal(helperDir("box", "/home/dev", { remoteDir: "~/tools/xh-worktree" }, APP), "/home/dev/tools/xh-worktree");
  assert.equal(helperDir("box", "/home/dev", { remoteDir: "/opt/xh-worktree/" }, APP), "/opt/xh-worktree");
  assert.equal(helperDir("box", "/home/dev", { remoteDir: "~" }, APP), "/home/dev");
});

test("helperNode: node by default", () => {
  assert.equal(helperNode(null, {}), "node");
  assert.equal(helperNode("box", {}), "node");
});

test("helperNode: config.node is used on another machine only", () => {
  assert.equal(helperNode("box", { node: "/opt/node/bin/node" }), "/opt/node/bin/node");
  assert.equal(helperNode(null, { node: "/opt/node/bin/node" }), "node");
});

test("parseConfig: missing or unreadable is {}", () => {
  assert.deepEqual(parseConfig(null), {});
  assert.deepEqual(parseConfig("not json"), {});
  assert.deepEqual(parseConfig("[1]"), {});
  assert.deepEqual(parseConfig('{"node":"/n"}'), { node: "/n" });
});
