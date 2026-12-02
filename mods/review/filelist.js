// File list helpers, pure and cheap enough for Herdr's engine. It kills a JS run past roughly 50-70ms, and a
// whole repo's list can run to thousands of paths, so no localeCompare (slow, and only code point order there)
// and no JSON round trips.

// Case-insensitive name order, ties by exact text. The sort runs on plain strings with no comparator, which the
// engine does natively: a JS comparator over a few thousand paths takes most of a run's time.
export function byName(items, nameOf = (x) => x) {
  const keyed = new Map();
  for (const item of items) {
    const name = nameOf(item), key = `${name.toLowerCase()}\u0000${name}`;
    if (keyed.has(key)) keyed.get(key).push(item); else keyed.set(key, [item]);
  }
  return [...keyed.keys()].sort().flatMap((key) => keyed.get(key));
}

export const sortFiles = (files) => byName(files, (f) => f.path);

// Same files with the same status and counts, in the same order.
export function sameFiles(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.path !== y.path || x.status !== y.status || x.add !== y.add || x.del !== y.del || Boolean(x.fresh) !== Boolean(y.fresh)
      || Boolean(x.dir) !== Boolean(y.dir) || Boolean(x.ignored) !== Boolean(y.ignored)) return false;
  }
  return true;
}

// Files as a tree: a folder's own files before its subfolders, folders by name. Built once per file list (the costly
// part); walkTree then reads only the open folders, cheap enough for every render. buildTreeSteps yields after each
// `size` files so a caller can pause between runs; the generator's return value is the tree. An entry with `dir: true`
// is a folder whose contents aren't listed (an ignored folder before it's opened): it makes the folder, not a file.
export function* buildTreeSteps(files, size) {
  const root = { dirs: new Map(), files: [] };
  for (let i = 0; i < files.length; i++) {
    const entry = files[i], parts = entry.path.split("/"), name = entry.dir ? null : parts.pop();
    let node = root;
    for (const p of parts) {
      let next = node.dirs.get(p);
      if (!next) { next = { dirs: new Map(), files: [] }; node.dirs.set(p, next); }
      node = next;
    }
    if (entry.dir) node.ignored = node.ignored || Boolean(entry.ignored);
    else node.files.push({ i, name });
    if ((i + 1) % size === 0) yield;
  }
  const order = (node) => {
    node.sorted = byName([...node.dirs], ([name]) => name);
    for (const [, dir] of node.sorted) order(dir);
  };
  order(root);
  return { files, root };
}

export function buildTree(files) {
  const steps = buildTreeSteps(files, Infinity);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

// The tree's rows, single-child directory chains compacted ("src/app"). `folded.has(path)` says a folder is closed;
// a closed folder's contents aren't visited.
export function walkTree(tree, folded) {
  const items = [];
  // rails[c]: the connector in column c (under the depth-c ancestor's chevron) continues past this row.
  const walk = (node, prefix, depth, rails) => {
    const dirs = node.sorted, count = dirs.length + node.files.length;
    node.files.forEach((f, k) => items.push({ dir: false, i: f.i, name: f.name, depth, rails, last: k === count - 1 }));
    dirs.forEach(([name, dir], k) => {
      // An ignored folder is never folded into its parent's name: it is where loading starts.
      while (dir.dirs.size === 1 && !dir.files.length && !dir.ignored) { const [[n, d]] = dir.sorted; name = `${name}/${n}`; dir = d; }
      const path = prefix + name, last = node.files.length + k === count - 1;
      const open = !folded.has(path);
      items.push({ dir: true, path, name, depth, rails, last, open, ignored: Boolean(dir.ignored) });
      if (open) walk(dir, `${path}/`, depth + 1, depth ? [...rails, !last] : []);
    });
  };
  walk(tree.root, "", 0, []);
  return items;
}

export const treeItems = (files, folded) => walkTree(buildTree(files), folded);

// Keyboard moves over walkTree rows, like a file explorer. `at` is the cursor's row (-1: none). Returns
// { to: row } to move the cursor, { toggle: path } to open or close a folder, or null to do nothing.
//   up/down by n (Infinity: the ends), "right": open a closed folder, else step into an open one,
//   "left": close an open folder, else go to the parent folder, "toggle": open or close the folder at the cursor.
export function treeMove(items, at, move) {
  if (!items.length) return null;
  const x = items[at];
  if (typeof move === "number") return { to: at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + move)) };
  if (!x) return { to: 0 };
  if (move === "toggle") return x.dir ? { toggle: x.path } : null;
  if (move === "right") {
    if (!x.dir) return null;
    if (!x.open) return { toggle: x.path };
    return items[at + 1]?.depth > x.depth ? { to: at + 1 } : null;
  }
  if (move === "left") {
    if (x.dir && x.open) return { toggle: x.path };
    for (let j = at - 1; j >= 0; j--) if (items[j].dir && items[j].depth < x.depth) return { to: j };
    return null;
  }
  return null;
}

// `git ls-files --others --ignored --exclude-standard --directory` output (newline separated): ignored files, and
// ignored folders (a trailing slash) as single entries, so node_modules costs one line.
export function parseIgnored(stdout) {
  return stdout.split("\n").filter(Boolean).map((line) => (line.endsWith("/")
    ? { path: line.slice(0, -1), status: "", add: 0, del: 0, dir: true, ignored: true }
    : { path: line, status: "", add: 0, del: 0, ignored: true }));
}

// `ls -1ApL <dir>` output: one level of an opened ignored folder (subfolders end in a slash). At most `cap` entries,
// then a `more` row saying how many were left out, so a huge folder can't swamp the list.
export function parseListing(dir, stdout, cap = 500) {
  const names = stdout.split("\n").filter(Boolean);
  const out = names.slice(0, cap).map((n) => (n.endsWith("/")
    ? { path: `${dir}/${n.slice(0, -1)}`, status: "", add: 0, del: 0, dir: true, ignored: true }
    : { path: `${dir}/${n}`, status: "", add: 0, del: 0, ignored: true }));
  if (names.length > cap) out.push({ path: `${dir}/… ${names.length - cap} more`, status: "", add: 0, del: 0, ignored: true, more: true });
  return out;
}

// `base` plus `extra` entries whose path isn't already there.
export function mergeFiles(base, extra) {
  const seen = new Set(base.map((f) => f.path));
  return base.concat(extra.filter((f) => !seen.has(f.path) && seen.add(f.path)));
}
