// Ranks markdown paths (relative to the repo root) for the picker. No herdr imports, so Node can test it.

const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const depth = (p) => p.split("/").length - 1;
const isReadme = (p) => /^readme\.(md|markdown)$/i.test(base(p));

function subsequence(query, text) {
  let i = 0;
  for (const c of text) if (c === query[i]) i++;
  return i === query.length;
}

function score(path, query) {
  const p = path.toLowerCase(), b = base(p);
  if (b.includes(query)) return 0;
  if (subsequence(query, b)) return 1;
  if (p.includes(query)) return 2;
  if (subsequence(query, p)) return 3;
  return -1;
}

export function rankFiles(paths, query) {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...paths].sort((a, b) => isReadme(b) - isReadme(a) || depth(a) - depth(b) || a.length - b.length || a.localeCompare(b));
  }
  return paths
    .map((path) => ({ path, s: score(path, q) }))
    .filter((r) => r.s >= 0)
    .sort((a, b) => a.s - b.s || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .map((r) => r.path);
}

// Splits a typed path at its last slash: the folder to list and the filter for its files.
export function splitPath(path) {
  const i = path.lastIndexOf("/");
  return { dir: path.slice(0, i + 1), rest: path.slice(i + 1) };
}

// Joins a listed folder and a file name, without doubling the slash for "/".
export const joinPath = (dir, name) => `${dir.replace(/\/+$/, "")}/${name}`;
