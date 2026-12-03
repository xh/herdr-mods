// Tests for bin/herdr-mods. Each test builds a temp clone (a copy of the
// script plus a few mod folders) and a temp app home, then runs the script.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bin/herdr-mods");

function setup(mods = ["xh-tabs", "xh-picker"]) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-")));
  const clone = path.join(root, "clone");
  fs.mkdirSync(path.join(clone, "bin"), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(clone, "bin/herdr-mods"));
  fs.chmodSync(path.join(clone, "bin/herdr-mods"), 0o755);
  for (const m of mods) fs.mkdirSync(path.join(clone, "mods", m), { recursive: true });
  const home = path.join(root, "home");
  const app = path.join(home, ".config/herdr-app");
  fs.mkdirSync(path.join(app, "mods"), { recursive: true });
  const list = (...names) => {
    fs.mkdirSync(path.join(app, "user/herdr-mods"), { recursive: true });
    fs.writeFileSync(path.join(app, "user/herdr-mods/mods.txt"), names.join("\n") + "\n");
  };
  const run = (...args) => {
    const r = spawnSync(path.join(clone, "bin/herdr-mods"), args, {
      encoding: "utf8",
      env: { ...process.env, HOME: home, HERDR_APP_HOME: app },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const linkOf = (p) => {
    try {
      return fs.readlinkSync(p);
    } catch {
      return null;
    }
  };
  return { root, clone, home, app, list, run, linkOf };
}

test("link creates links for listed mods", () => {
  const t = setup();
  t.list("xh-tabs");
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-tabs")), path.join(t.clone, "mods/xh-tabs"));
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-picker")), null);
});

test("link touches each kept link, so Herdr reloads the mod after a pull", () => {
  const t = setup();
  t.list("xh-tabs");
  t.run("link");
  const dest = path.join(t.app, "mods/xh-tabs");
  const old = new Date("2020-01-01T00:00:00Z");
  fs.lutimesSync(dest, old, old);
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.lstatSync(dest).mtimeMs > old.getTime() + 1000, "link mtime did not move");
});

test("link replaces an old copy that holds only app-written files", () => {
  const t = setup();
  t.list("xh-tabs", "xh-picker");
  const old = path.join(t.app, "mods/xh-tabs");
  fs.mkdirSync(path.join(old, ".cache"), { recursive: true });
  fs.writeFileSync(path.join(old, "jsconfig.json"), "{}");
  fs.writeFileSync(path.join(old, "herdr.d.ts"), "");
  fs.writeFileSync(path.join(old, ".cache/photo.jpg"), "x");
  const kept = path.join(t.app, "mods/xh-picker");
  fs.mkdirSync(kept);
  fs.writeFileSync(path.join(kept, "jsconfig.json"), "{}");
  fs.writeFileSync(path.join(kept, "main.js"), "// mine");
  const r = t.run("link");
  assert.equal(t.linkOf(old), path.join(t.clone, "mods/xh-tabs"), r.out);
  assert.equal(t.linkOf(kept), null);
  assert.ok(fs.existsSync(path.join(kept, "main.js")));
  assert.match(r.out, /skip xh-picker/);
  assert.equal(r.code, 1);
});

test("link keeps an old copy it cannot fully read", () => {
  const t = setup();
  t.list("xh-tabs");
  const old = path.join(t.app, "mods/xh-tabs");
  fs.mkdirSync(path.join(old, "locked"), { recursive: true });
  fs.writeFileSync(path.join(old, "jsconfig.json"), "{}");
  fs.writeFileSync(path.join(old, "locked/notes.txt"), "mine");
  fs.chmodSync(path.join(old, "locked"), 0o000);
  try {
    const r = t.run("link");
    assert.match(r.out, /skip xh-tabs/);
    assert.ok(fs.existsSync(path.join(old, "jsconfig.json")), "old copy was cleared");
  } finally {
    fs.chmodSync(path.join(old, "locked"), 0o755);
  }
});

test("link leaves a link alone when nothing in the mod is newer, so Herdr does not reload it", () => {
  const t = setup();
  t.list("xh-tabs");
  t.run("link");
  const dest = path.join(t.app, "mods/xh-tabs");
  const later = new Date(Date.now() + 3600_000);
  fs.lutimesSync(dest, later, later);
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.equal(Math.round(fs.lstatSync(dest).mtimeMs / 1000), Math.round(later.getTime() / 1000));
});

test("link leaves an existing correct link in place", () => {
  const t = setup();
  t.list("xh-tabs");
  t.run("link");
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-tabs")), path.join(t.clone, "mods/xh-tabs"));
});

test("link refuses a real folder", () => {
  const t = setup();
  t.list("xh-tabs");
  fs.mkdirSync(path.join(t.app, "mods/xh-tabs"));
  fs.writeFileSync(path.join(t.app, "mods/xh-tabs/main.js"), "keep");
  const r = t.run("link");
  assert.equal(r.code, 1);
  assert.match(r.out, /skip xh-tabs/);
  assert.equal(fs.readFileSync(path.join(t.app, "mods/xh-tabs/main.js"), "utf8"), "keep");
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-tabs")), null);
});

test("link refuses a link that points elsewhere", () => {
  const t = setup();
  t.list("xh-tabs");
  fs.symlinkSync("/tmp", path.join(t.app, "mods/xh-tabs"));
  const r = t.run("link");
  assert.equal(r.code, 1);
  assert.match(r.out, /skip xh-tabs/);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-tabs")), "/tmp");
});

test("link prunes unlisted links into the clone", () => {
  const t = setup();
  t.list("xh-tabs", "xh-picker");
  t.run("link");
  t.list("xh-picker");
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-tabs")), null);
  assert.equal(fs.existsSync(path.join(t.app, "mods/xh-tabs")), false);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-picker")), path.join(t.clone, "mods/xh-picker"));
});

test("link leaves links elsewhere alone", () => {
  const t = setup();
  t.list("xh-tabs");
  fs.symlinkSync("/tmp", path.join(t.app, "mods/other"));
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.equal(t.linkOf(path.join(t.app, "mods/other")), "/tmp");
});

test("link reports unknown names", () => {
  const t = setup();
  t.list("nope", "# a comment", "", "xh-tabs");
  const r = t.run("link");
  assert.equal(r.code, 1);
  assert.match(r.out, /unknown nope/);
  assert.doesNotMatch(r.out, /unknown #/);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-tabs")), path.join(t.clone, "mods/xh-tabs"));
});

test("link works with no mods.txt", () => {
  const t = setup();
  const r = t.run("link");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(path.join(t.app, "user/herdr-mods/mods.txt").replace(/[.]/g, "\\.")));
  assert.deepEqual(fs.readdirSync(path.join(t.app, "mods")), []);
  assert.equal(fs.existsSync(path.join(t.home, ".local/share/herdr-mods")), false);
});

test("link fills ~/.local/share/herdr-mods", () => {
  const t = setup();
  t.list("xh-tabs", "xh-picker");
  t.run("link");
  const share = path.join(t.home, ".local/share/herdr-mods");
  assert.equal(t.linkOf(path.join(share, "xh-tabs")), path.join(t.clone, "mods/xh-tabs"));
  t.list("xh-picker");
  t.run("link");
  assert.equal(t.linkOf(path.join(share, "xh-tabs")), null);
  assert.equal(t.linkOf(path.join(share, "xh-picker")), path.join(t.clone, "mods/xh-picker"));
});

test("unlink removes only links into the clone", () => {
  const t = setup();
  t.list("xh-tabs");
  t.run("link");
  fs.symlinkSync("/tmp", path.join(t.app, "mods/xh-picker"));
  let r = t.run("unlink", "xh-tabs");
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.existsSync(path.join(t.app, "mods/xh-tabs")), false);
  assert.equal(t.linkOf(path.join(t.home, ".local/share/herdr-mods/xh-tabs")), null);
  r = t.run("unlink", "xh-picker");
  assert.equal(r.code, 1);
  assert.equal(t.linkOf(path.join(t.app, "mods/xh-picker")), "/tmp");
});

test("status lists every mod in the clone with its state", () => {
  const t = setup(["xh-a", "xh-b", "xh-c", "xh-d"]);
  t.list("xh-a", "xh-b", "xh-c");
  fs.mkdirSync(path.join(t.app, "mods/xh-c"));
  fs.writeFileSync(path.join(t.app, "mods/xh-c/main.js"), "mine");
  t.run("link");
  fs.unlinkSync(path.join(t.app, "mods/xh-b"));
  const r = t.run("status");
  assert.equal(r.code, 0, r.out);
  const lines = r.out.trim().split("\n");
  assert.deepEqual(lines.map((l) => l.trim().split(/\s+/)[0]), ["xh-a", "xh-b", "xh-c", "xh-d"]);
  assert.match(lines[0], /linked$/);
  assert.match(lines[1], /listed, not linked$/);
  assert.match(lines[2], /blocked \(folder\)$/);
  assert.match(lines[3], /available$/);
});
