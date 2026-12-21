// Folder listing and matching for the dialog. No herdr imports, so Node can test it.

// Splits a typed path at its last slash: the folder to list and the part being typed.
export function splitPath(path) {
  const i = path.lastIndexOf("/");
  return { dir: path.slice(0, i + 1), rest: path.slice(i + 1) };
}

// The subfolders of `rest`'s folder that match it, best first: the exact name, then names that start with it,
// then names that contain it, ignoring case. Hidden folders only once `rest` starts with a dot.
export function matchFolders(names, rest) {
  const q = rest.toLowerCase(), hidden = q.startsWith(".");
  const rank = (n) => n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : -1;
  return names
    .filter((name) => hidden || !name.startsWith("."))
    .map((name) => ({ name, r: rank(name.toLowerCase()) }))
    .filter((m) => m.r >= 0)
    .sort((a, b) => a.r - b.r || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((m) => m.name);
}

// Lists one folder's subfolders on the space's machine, one name per line. A leading ~ is that machine's home, and an
// empty folder means where exec starts (also its home). Exits 1 when the folder can't be entered.
export const LIST = `p="$1"; case "$p" in "") p=.;; "~"|"~/"*) p="$HOME\${p#\\~}";; esac
cd "$p" 2>/dev/null || exit 1
for f in * .*; do case "$f" in .|..) continue;; esac; [ -d "$f" ] && printf '%s\\n' "$f"; done; exit 0`;

export const parseList = (stdout) => stdout.split("\n").filter(Boolean);
