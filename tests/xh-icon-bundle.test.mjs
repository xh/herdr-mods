import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { buildIcons, parseSvg, SRC, OUT, SETS } from "../bin/build-icons.mjs";
import { ensureIcons, dropOldIcons, svgText, CACHE, DONE } from "../mods/xh-spaces/icon-cache.js";
import { iconPath } from "../mods/xh-spaces/icon-path.js";

const HOME = "/home";
const built = buildIcons();

test("bundles in xh-icon-picker match assets/icons (run node bin/build-icons.mjs)", () => {
  const committed = readdirSync(OUT).filter((f) => f === "icons.json" || /-svg-.+\.json$/.test(f)).sort();
  assert.deepEqual(committed, Object.keys(built).sort());
  for (const [name, text] of Object.entries(built)) assert.equal(readFileSync(join(OUT, name), "utf8"), text, name);
});

test("every bundle fits readTextFile's 1 MiB cap", () => {
  for (const [name, text] of Object.entries(built)) assert.ok(Buffer.byteLength(text) < 1024 * 1024, name);
});

test("an unpacked icon is its source minus comments, class and whitespace", () => {
  const fa = readFileSync(join(SRC, "solid/house.svg"), "utf8");
  const { head, icon } = parseSvg(fa, "house");
  const out = svgText(head, icon);
  assert.ok(out.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="currentColor" d="M277.8'));
  assert.ok(!out.includes("<!--"));
  const lucide = svgText(...Object.values(parseSvg(readFileSync(join(SRC, "lucide/house.svg"), "utf8"), "house")));
  assert.ok(!lucide.includes("class="));
  assert.ok(lucide.includes('stroke="currentColor"') && lucide.includes('viewBox="0 0 24 24"'));
  assert.ok(lucide.endsWith("/></svg>"));
});

test("every source icon is in a bundle", () => {
  const manifest = JSON.parse(built["icons.json"]);
  for (const set of SETS) {
    const names = new Set(manifest.sets[set].chunks.flatMap((c) => Object.keys(JSON.parse(built[c]))));
    assert.equal(names.size, readdirSync(join(SRC, set)).filter((f) => f.endsWith(".svg")).length, set);
  }
});

test("the icon-path helper's copies match", () => {
  const copies = ["xh-spaces", "xh-agents", "xh-picker", "xh-icon-picker"].map((m) => readFileSync(join(OUT, "..", m, "icon-path.js"), "utf8"));
  for (const c of copies) assert.equal(c, copies[0]);
});

test("iconPath: null until unpacked, else the set's folder", () => {
  assert.equal(iconPath(null, "lucide:house"), null);
  assert.equal(iconPath("user/xh-icon-picker/abc", undefined), null);
  assert.equal(iconPath("user/xh-icon-picker/abc", "lucide:house"), "user/xh-icon-picker/abc/lucide/house.svg");
  assert.equal(iconPath("user/xh-icon-picker/abc", "house"), "user/xh-icon-picker/abc/solid/house.svg");
});

// A fake of the file calls: built bundles under the mod folder, plus whatever gets written.
function fakeIo() {
  const files = new Map(Object.entries(built).map(([n, t]) => [`${HOME}/mods/xh-icon-picker/${n}`, t]));
  const io = {
    files,
    writes: 0,
    async readTextFile(p) { return files.get(p) ?? null; },
    async writeFile(p, t) { io.writes++; files.set(p, t); },
    async mkdir() {},
    async exists(p) { return files.has(p); },
    async readdir(p) {
      const kids = new Set([...files.keys()].filter((f) => f.startsWith(`${p}/`)).map((f) => f.slice(p.length + 1).split("/")[0]));
      if (!kids.size) throw new Error("ENOENT");
      return [...kids];
    },
    async unlink(p) { files.delete(p); },
    async rmdir() {},
  };
  return io;
}

test("ensureIcons unpacks every icon, marks it done, and skips the work next time", async () => {
  const io = fakeIo();
  const { hash } = JSON.parse(built["icons.json"]);
  const dir = await ensureIcons(io, HOME, () => true);
  assert.equal(dir, `${CACHE}/${hash}`);
  assert.ok(io.files.has(`${HOME}/${dir}/${DONE}`));
  assert.ok(io.files.get(`${HOME}/${dir}/lucide/house.svg`).startsWith("<svg "));
  assert.ok(io.files.has(`${HOME}/${dir}/solid/house.svg`));
  const writes = io.writes;
  assert.equal(await ensureIcons(io, HOME, () => true), dir);
  assert.equal(io.writes, writes);
});

test("ensureIcons stops without a done-marker when another copy takes over", async () => {
  const io = fakeIo();
  let calls = 0;
  assert.equal(await ensureIcons(io, HOME, () => calls++ < 3), null);
  assert.ok(![...io.files.keys()].some((f) => f.endsWith(DONE)));
  assert.ok(io.writes > 0 && io.writes < 400);
});

test("ensureIcons does nothing when xh-icon-picker isn't installed", async () => {
  const io = fakeIo();
  io.files.clear();
  assert.equal(await ensureIcons(io, HOME, () => true), null);
  assert.equal(io.writes, 0);
});

test("dropOldIcons deletes other versions and keeps the current one", async () => {
  const io = fakeIo();
  io.files.set(`${HOME}/${CACHE}/old/lucide/x.svg`, "<svg/>");
  io.files.set(`${HOME}/${CACHE}/old/${DONE}`, "old");
  io.files.set(`${HOME}/${CACHE}/new/lucide/x.svg`, "<svg/>");
  await dropOldIcons(io, HOME, `${CACHE}/new`);
  assert.ok(![...io.files.keys()].some((f) => f.includes(`${CACHE}/old/`)));
  assert.ok(io.files.has(`${HOME}/${CACHE}/new/lucide/x.svg`));
});

test("ensureIcons fails without a done-marker while a chunk is missing (mid-deploy)", async () => {
  const io = fakeIo();
  const { sets } = JSON.parse(built["icons.json"]);
  io.files.delete(`${HOME}/mods/xh-icon-picker/${sets.solid.chunks.at(-1)}`);
  await assert.rejects(ensureIcons(io, HOME, () => true), /is missing/);
  assert.ok(![...io.files.keys()].some((f) => f.endsWith(DONE)));
});

test("chunk names carry the manifest's hash", () => {
  const { hash, sets } = JSON.parse(built["icons.json"]);
  for (const set of SETS) for (const c of sets[set].chunks) assert.ok(c.startsWith(`${set}-svg-${hash}-`), c);
});
