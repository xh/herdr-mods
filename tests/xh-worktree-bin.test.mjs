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
// A fake hc: logs each call as one JSON array, and answers run with a terminal address.
const fake = join(root, "fakebin", "hc");
writeFileSync(
  fake,
  `#!/usr/bin/env bash\npython3 -c 'import json,sys; print(json.dumps(sys.argv[1:]))' "$@" >> "${logFile}"\n[[ "$1" == run ]] && echo "\${FAKE_HC_OUT:-{\\"address\\":\\"t42\\"}}"\nexit \${FAKE_HC_EXIT:-0}\n`
);
chmodSync(fake, 0o755);

function run(args, extra = {}) {
  writeFileSync(logFile, "");
  const env = { ...process.env, XH_PROVISION_WORKTREE: stub, SHELL: "/bin/bash", ...extra, PATH: `${join(root, "fakebin")}:${process.env.PATH}` };
  if (!extra.HC_TERMINAL_ID) delete env.HC_TERMINAL_ID;
  const r = spawnSync("bash", [bin, ...args], { env, encoding: "utf8" });
  const lines = readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { ...r, lines };
}

// The hc run call: its options before "--", and the command after.
const runOf = (r) => r.lines.find((l) => l[0] === "run");
const opts = (l) => (l.includes("--") ? l.slice(0, l.indexOf("--")) : l);
const cmdOf = (l) => (l.includes("--") ? l.slice(l.indexOf("--") + 1) : []);
const label = (l, key) => opts(l).filter((x, i, a) => a[i - 1] === "--label").find((x) => x.startsWith(`${key}=`))?.slice(key.length + 1);

test("member flags: a new space through hc run, with name, task, stay and print", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "--name", "x-repo", "--task", "hi", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  const l = runOf(r);
  assert.ok(l, JSON.stringify(r.lines));
  for (const f of ["--bg", "--keep", "--no-parent", "--no-notify", "--json"]) assert.ok(opts(l).includes(f), f);
  assert.equal(opts(l)[opts(l).indexOf("--cwd") + 1], wt);
  assert.match(label(l, "herdr.space"), /^sp[0-9a-f]{32}$/);
  assert.match(label(l, "herdr.tab"), /^tb[0-9a-f]{32}$/);
  assert.deepEqual(cmdOf(l), ["/bin/bash", "-ilc", '"$@"; exec "$0" -il', "/bin/bash", "claude", "-n", "x-repo", "hi"]);
  assert.equal(r.stdout, `${wt}\tt42\n`);
});

test("--into-space opens a tab in that space, machine prefix dropped", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "--name", "x-repo", "--into-space", "studio/sp3", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  const l = runOf(r);
  assert.equal(label(l, "herdr.space"), "sp3");
  assert.match(label(l, "herdr.tab"), /^tb[0-9a-f]{32}$/);
  assert.equal(r.stdout, `${wt}\tt42\n`);
});

test("plain --open --claude: claude in the login shell, no stdout, closes its own terminal", () => {
  const r = run(["--open", "--claude", "feat"], { HC_TERMINAL_ID: "t7" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cmdOf(runOf(r)).slice(4), ["claude"]);
  assert.equal(r.stdout, "");
  assert.deepEqual(r.lines.at(-1), ["kill", "t7"]);
});

test("--open without --claude starts the machine's shell", () => {
  const r = run(["--open", "feat"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cmdOf(runOf(r)), []);
});

test("--focus-token labels the terminal, --no-focus leaves it out", () => {
  const r = run(["--open", "--claude", "--focus-token", "abc", "feat"]);
  assert.equal(label(runOf(r), "xh.focus"), "abc");
  const n = run(["--open", "--claude", "--focus-token", "abc", "--no-focus", "feat"]);
  assert.equal(label(runOf(n), "xh.focus"), undefined);
});

test("--print fails with a message when hc run returns no terminal", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "feat"], { FAKE_HC_OUT: '{"error":"x"}' });
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /no terminal address.*"error":"x"/);
});

test("--print keeps stdout empty when provisioning fails", () => {
  const r = run(["--open", "--claude", "--stay", "--print", "feat"], { FAKE_PROVISION_FAIL: "1" });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /provisioning stopped/);
  assert.equal(runOf(r), undefined);
});

test("a failed hc run is reported with its output", () => {
  const r = run(["--open", "--claude", "feat"], { FAKE_HC_OUT: '{"error":"x"}', FAKE_HC_EXIT: "1" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /hc run failed: .*"error":"x"/);
});
