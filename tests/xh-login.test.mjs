import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { LOGIN, viaLogin } from "../mods/xh-worktree/login.js";

test("xh-servers' and xh-agents' login.js are copies of xh-worktree's", () => {
  for (const m of ["xh-servers", "xh-agents"]) assert.equal(readFileSync(`mods/${m}/login.js`, "utf8"), readFileSync("mods/xh-worktree/login.js", "utf8"), m);
});

for (const shell of ["/bin/bash", "/bin/zsh"].filter(existsSync)) {
  test(`LOGIN runs argv unquoted through ${shell}`, () => {
    const [cmd, args] = viaLogin(["printf", "<%s>", "a b", "$HOME", "it's"]);
    const r = spawnSync(cmd, args, { env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin", SHELL: shell }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.endsWith("<a b><$HOME><it's>"), r.stdout);
  });
}

test("LOGIN falls back to bash without $SHELL", () => {
  const [cmd, args] = viaLogin(["sh", "-c", "echo ok"]);
  const r = spawnSync(cmd, args, { env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.trim().endsWith("ok"));
});

test("tab argv form: [...LOGIN, cmd, args]", () => {
  assert.deepEqual(viaLogin(["x", "y"]), [LOGIN[0], [...LOGIN.slice(1), "x", "y"]]);
});
