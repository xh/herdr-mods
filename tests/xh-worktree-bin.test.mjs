import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const bin = resolve("mods/xh-worktree/xh-worktree");
const root = mkdtempSync(join(tmpdir(), "xh-wt-bin-"));
const wt = join(root, "wt");
mkdirSync(wt);
const logFile = join(root, "log");
const stub = join(root, "provision.sh");
writeFileSync(stub, `#!/usr/bin/env bash\necho "provisioning" >&2\n[[ -n "\${FAKE_PROVISION_FAIL:-}" ]] && exit 1\necho "${wt}"\n`);
chmodSync(stub, 0o755);
mkdirSync(join(root, "fakebin"));
const fake = join(root, "fakebin", "herdr-app");
writeFileSync(
  fake,
  `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${logFile}"\necho "\${FAKE_HERDR_OUT:-{\\"space\\":\\"s9\\",\\"tab\\":\\"b9\\",\\"terminal\\":\\"t42\\"}}"\nexit \${FAKE_HERDR_EXIT:-0}\n`
);
chmodSync(fake, 0o755);

function run(args, extra = {}) {
  writeFileSync(logFile, "");
  const env = { ...process.env, XH_PROVISION_WORKTREE: stub, ...extra, PATH: `${join(root, "fakebin")}:${process.env.PATH}` };
  delete env.HC_TERMINAL_ID;
  const r = spawnSync("bash", [bin, ...args], { env, encoding: "utf8" });
  const lines = readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean);
  return { ...r, lines };
}

// Split a logged line into words, keeping the JSON argv value intact.
const split = (line) => line.split(" ");
const argvOf = (line) => JSON.parse(line.slice(line.indexOf("--argv ") + 7).split(" --task")[0]);

test("member flags: space.new with name, task, stay and print", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "--name", "x-repo", "--task", "hi", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.lines.length, 1);
  const l = r.lines[0];
  assert.ok(l.startsWith(`do space.new --folder ${wt} --machine  --argv `), l);
  assert.deepEqual(argvOf(l), ["claude", "-n", "x-repo"]);
  assert.ok(l.endsWith("--task hi"), l);
  assert.equal(r.stdout, `${wt}\tt42\n`);
});

test("--into-space opens a tab in that space", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "--name", "x-repo", "--task", "hi", "--into-space", "s3", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  const l = r.lines[0];
  assert.ok(l.startsWith("do tab.new --space s3 --name x-repo --argv "), l);
  assert.deepEqual(argvOf(l), ["claude", "-n", "x-repo"]);
  assert.equal(r.stdout, `${wt}\tt42\n`);
});

test("plain --open --claude is unchanged: space.new, claude, no stdout", () => {
  const r = run(["--open", "--claude", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.lines.length, 1);
  assert.ok(r.lines[0].startsWith(`do space.new --folder ${wt} --machine  --argv `), r.lines[0]);
  assert.deepEqual(argvOf(r.lines[0]), ["claude"]);
  assert.equal(r.stdout, "");
});

test("--print fails with a message when herdr-app returns no terminal", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "feat"], { FAKE_HERDR_OUT: '{"error":"x"}' });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /no terminal address.*"error":"x"/);
});

test("--print keeps stdout empty when provisioning fails", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "feat"], { FAKE_PROVISION_FAIL: "1" });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /provisioning stopped/);
});

test("--no-focus maps to --focus false", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "--no-focus", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.lines[0].endsWith("--focus false"), r.lines[0]);
  const t = run(["--open", "--claude", "--stay", "--print", "--no-focus", "--into-space", "s3", "--name", "n", "feat"]);
  assert.ok(t.lines[0].startsWith("do tab.new") && t.lines[0].endsWith("--focus false"), t.lines[0]);
});

test("a failed herdr-app is reported with its output", () => {
  const r = run(["--open", "--claude", "feat"], { FAKE_HERDR_OUT: '{"error":"x"}', FAKE_HERDR_EXIT: "1" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /herdr-app failed: .*"error":"x"/);
});
