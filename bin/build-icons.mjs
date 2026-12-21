#!/usr/bin/env node
// Pack assets/icons/{lucide,solid}/*.svg into a few JSON bundles in mods/xh-icon-picker/.
// xh-spaces unpacks them into user/xh-icon-picker/<hash>/ (see mods/xh-spaces/icon-cache.js).
//
//   node bin/build-icons.mjs        write the bundles
//
// Each SVG loses its comments, class and extra whitespace. What is left is its set's shared <svg ...> head,
// its viewBox and its inner markup. Bundles stay under readTextFile's 1 MiB cap.

import { readdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const SRC = join(ROOT, "assets/icons");
export const OUT = join(ROOT, "mods/xh-icon-picker");
export const SETS = ["lucide", "solid"];
const CHUNK = 900_000; // bytes per bundle; readTextFile reads at most 1 MiB
const CAP = 1024 * 1024;
const BUNDLE_FILE = /^(lucide|solid)-svg-[0-9a-f]+-\d+\.json$/;

// One SVG file -> { head, icon: [viewBox, inner] }. head is the <svg> tag with a {vb} slot.
export function parseSvg(text, file) {
  const t = text.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").replace(/>\s+</g, "><").replace(/\s*\/>/g, "/>").trim();
  const m = t.match(/^<svg\s([^>]*)>([\s\S]*)<\/svg>$/);
  if (!m) throw new Error(`${file}: not a single <svg> element`);
  const attrs = [...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].filter(([, k]) => k !== "class");
  const vb = attrs.find(([, k]) => k === "viewBox");
  if (!vb) throw new Error(`${file}: no viewBox`);
  const head = `<svg ${attrs.map(([, k, v]) => (k === "viewBox" ? `${k}="{vb}"` : `${k}="${v}"`)).join(" ")}>`;
  return { head, icon: [vb[2], m[2]] };
}

// The bundle files, by name: icons.json (the manifest) and <set>-svg-<hash>-<n>.json. The hash in the chunk names
// means a half-deployed version can't pair a new manifest with old chunks: the unpack fails and retries later.
export function buildIcons(src = SRC) {
  const files = {};
  const sets = {};
  for (const set of SETS) {
    const names = readdirSync(join(src, set)).filter((f) => f.endsWith(".svg")).sort();
    let head = null;
    const chunks = [];
    let chunk = {}, size = 2;
    for (const f of names) {
      const p = parseSvg(readFileSync(join(src, set, f), "utf8"), `${set}/${f}`);
      if (head === null) head = p.head;
      else if (p.head !== head) throw new Error(`${set}/${f}: its <svg> tag differs from the set's: ${p.head}`);
      const entry = JSON.stringify(f.slice(0, -4)).length + JSON.stringify(p.icon).length + 2;
      if (size + entry > CHUNK && Object.keys(chunk).length) { chunks.push(chunk); chunk = {}; size = 2; }
      chunk[f.slice(0, -4)] = p.icon;
      size += entry;
    }
    chunks.push(chunk);
    sets[set] = { head, chunks: chunks.map((c) => JSON.stringify(c)) };
  }
  const sha = createHash("sha256");
  for (const set of SETS) sha.update(set).update(sets[set].head).update(sets[set].chunks.join("\n"));
  const hash = sha.digest("hex").slice(0, 12);
  for (const set of SETS) {
    sets[set].chunks = sets[set].chunks.map((text, i) => {
      const name = `${set}-svg-${hash}-${i}.json`;
      files[name] = text;
      return name;
    });
  }
  files["icons.json"] = JSON.stringify({ hash, sets }, null, 2) + "\n";
  for (const [name, text] of Object.entries(files)) {
    if (Buffer.byteLength(text) >= CAP) throw new Error(`${name} is ${Buffer.byteLength(text)} bytes: readTextFile reads at most 1 MiB`);
  }
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = buildIcons();
  for (const f of readdirSync(OUT)) if (BUNDLE_FILE.test(f) && !(f in files)) unlinkSync(join(OUT, f));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(OUT, name), text);
  for (const [name, text] of Object.entries(files)) console.log(`${name}  ${Buffer.byteLength(text)} bytes`);
}
