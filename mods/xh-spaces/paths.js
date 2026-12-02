// Pure helpers for the personal files xh-spaces keeps in user/xh-spaces/.
// No Herdr imports, so node tests can load this file.

const FILES = {
  "xh.spaceIcons": "space-icons.json",
  "xh.spaceGroups": "space-groups.json",
};

// The app-home-relative path of the file behind shared `key`.
export function syncedPath(key) {
  const name = FILES[key];
  if (!name) throw new Error(`xh-spaces: no file for ${key}`);
  return `user/xh-spaces/${name}`;
}

// Write `text` to `path` if it still holds `prev` (null: no file yet). Makes the parent
// folder first, so the first save works with no user/xh-spaces/. If the file changed on
// disk, retry once against what is there now. io: { mkdir, readTextFile, writeTextFile }.
export async function saveText(io, path, text, prev) {
  await io.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true }).catch(() => {});
  try {
    await io.writeTextFile(path, text, prev);
  } catch {
    await io.writeTextFile(path, text, await io.readTextFile(path));
  }
}
