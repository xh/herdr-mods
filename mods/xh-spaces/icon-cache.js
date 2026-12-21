// Unpacks xh-icon-picker's icon bundles into user/xh-icon-picker/<hash>/, so mods can draw them with svg().
// The bundles exist because hpull's per-file cost on Windows made 4,357 SVG files slow to deploy.
// No Herdr imports, so node tests can load this file. bin/build-icons.mjs writes the bundles.

export const CACHE = "user/xh-icon-picker";
export const BUNDLE = "mods/xh-icon-picker";
export const DONE = ".done";

// One icon's SVG text from its set's head (with a {vb} slot) and the icon's [viewBox, inner markup].
export function svgText(head, [viewBox, inner]) {
  return `${head.replace("{vb}", viewBox)}${inner}</svg>`;
}

// Make sure the bundle's icons are on disk and return the folder to draw from (app-home-relative), or null.
//   io: { readTextFile, writeFile, mkdir, exists } (absolute paths)
//   home: appHome()
//   claimed(): false once another copy has taken over the unpack; this one then stops and returns null.
// An interrupted or failed run leaves no done-marker, so the next try rewrites every file.
export async function ensureIcons(io, home, claimed) {
  const text = await io.readTextFile(`${home}/${BUNDLE}/icons.json`).catch(() => null);
  if (!text) return null; // xh-icon-picker isn't installed
  const manifest = JSON.parse(text);
  const dir = `${CACHE}/${manifest.hash}`;
  if (await io.exists(`${home}/${dir}/${DONE}`)) return dir;
  let n = 0;
  for (const [set, { head, chunks }] of Object.entries(manifest.sets)) {
    await io.mkdir(`${home}/${dir}/${set}`, { recursive: true });
    for (const chunk of chunks) {
      const text = await io.readTextFile(`${home}/${BUNDLE}/${chunk}`);
      if (!text) throw new Error(`${chunk} is missing`); // mid-deploy: the caller tries again later
      const icons = JSON.parse(text);
      for (const [name, icon] of Object.entries(icons)) {
        if (n++ % 100 === 0 && !claimed()) return null;
        await io.writeFile(`${home}/${dir}/${set}/${name}.svg`, svgText(head, icon));
      }
    }
  }
  await io.writeFile(`${home}/${dir}/${DONE}`, manifest.hash);
  return dir;
}

// Delete every unpacked version but `keep`. io: { readdir, unlink, rmdir } (absolute paths).
export async function dropOldIcons(io, home, keep) {
  const root = `${home}/${CACHE}`;
  for (const hash of await io.readdir(root).catch(() => [])) {
    if (`${CACHE}/${hash}` === keep) continue;
    const dir = `${root}/${hash}`;
    for (const entry of await io.readdir(dir).catch(() => [])) {
      const sub = `${dir}/${entry}`;
      const files = await io.readdir(sub).catch(() => null);
      if (files) {
        for (const f of files) await io.unlink(`${sub}/${f}`).catch(() => {});
        await io.rmdir(sub).catch(() => {});
      } else await io.unlink(sub).catch(() => {});
    }
    await io.rmdir(dir).catch(() => {});
  }
}
