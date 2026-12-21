import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitPath, matchFolders, LIST, parseList } from "../mods/xh-space-folder/folders.js";

test("splitPath: the folder to list and the part being typed", () => {
  assert.deepEqual(splitPath("~/"), { dir: "~/", rest: "" });
  assert.deepEqual(splitPath("~/dev/ho"), { dir: "~/dev/", rest: "ho" });
  assert.deepEqual(splitPath("/srv"), { dir: "/", rest: "srv" });
  assert.deepEqual(splitPath("dev"), { dir: "", rest: "dev" });
});

const names = ["hoist-herdr", "Hoist", "my-hoist", "apps", ".config", ".hoist"];

test("matchFolders: exact, then starts with, then contains, ignoring case", () => {
  assert.deepEqual(matchFolders(names, "hoist"), ["Hoist", "hoist-herdr", "my-hoist"]);
  assert.deepEqual(matchFolders(names, "HO"), ["Hoist", "hoist-herdr", "my-hoist"]);
  assert.deepEqual(matchFolders(names, "zz"), []);
});

test("matchFolders: hidden folders only once a dot is typed", () => {
  assert.deepEqual(matchFolders(names, ""), ["apps", "Hoist", "hoist-herdr", "my-hoist"]);
  assert.deepEqual(matchFolders(names, "."), [".config", ".hoist"]);
  assert.deepEqual(matchFolders(names, ".h"), [".hoist"]);
});

test("LIST: subfolders only, ~ expanded, missing folder exits 1", () => {
  const home = mkdtempSync(join(tmpdir(), "sf-"));
  mkdirSync(join(home, "dev"));
  mkdirSync(join(home, ".hidden"));
  mkdirSync(join(home, "with space"));
  writeFileSync(join(home, "file.txt"), "");
  const list = (dir) => parseList(execFileSync("sh", ["-c", LIST, "sh", dir], { cwd: home, env: { HOME: home } }).toString()).sort();
  const all = [".hidden", "dev", "with space"];
  assert.deepEqual(list("~/"), all);
  assert.deepEqual(list("~"), all);
  assert.deepEqual(list(""), all);
  assert.deepEqual(list(`${home}/`), all);
  assert.deepEqual(list("~/dev/"), []);
  assert.throws(() => execFileSync("sh", ["-c", LIST, "sh", "~/nope/"], { env: { HOME: home } }), (e) => e.status === 1);
});
