// XH: the picker's rows, kept pure so tests/xh-worktree.test.mjs can run them in node.

// Branches without a checkout shown before anything is typed.
export const RECENT = 5;

// "name" or "name from <base>".
export const parse = (text) => text.trim().match(/^(\S+)(?:\s+(?:from|off)\s+(\S+))?$/);

// `for-each-ref --format=%(refname)%09%(committerdate:unix)` output over refs/heads and
// refs/remotes/origin, read into every branch name and the branches no checkout has:
// one row per name, newest commit first, { branch, at, local }.
export function readRefs(out, list) {
  const byName = new Map();
  for (const line of out.split("\n")) {
    const [ref, at] = line.split("\t");
    const branch = ref?.replace(/^refs\/(heads|remotes\/origin)\//, "");
    if (!branch || branch === "HEAD") continue;
    const b = byName.get(branch) ?? { branch, at: 0, local: false };
    b.at = Math.max(b.at, Number(at) || 0);
    b.local ||= ref.startsWith("refs/heads/");
    byName.set(branch, b);
  }
  const taken = new Set(list.map((c) => c.branch));
  return {
    branches: new Set(byName.keys()),
    refs: [...byName.values()].filter((b) => !taken.has(b.branch)).sort((a, b) => b.at - a.at),
  };
}

// Checkouts matching the typed branch, then branches without a checkout (the RECENT newest
// until something is typed, an exact match first), then a row to create the typed branch
// unless a checkout or branch row already covers it. Branch rows are create rows for an
// existing branch, so they take the same path.
export function pickRows(text, list, refs, branches) {
  const m = parse(text);
  const f = (m ? m[1] : text.trim()).toLowerCase();
  const rows = list.filter((c) => !f || `${c.branch ?? ""} ${c.path}`.toLowerCase().includes(f));
  const shown = f ? refs.filter((b) => b.branch.toLowerCase().includes(f)) : refs.slice(0, RECENT);
  if (m) shown.sort((a, b) => (b.branch === m[1]) - (a.branch === m[1]));
  rows.push(...shown.map((b) => ({ ...b, create: true, base: null, existing: true, ref: true })));
  const covered = list.some((c) => c.branch === m?.[1]) || (!m?.[2] && shown.some((b) => b.branch === m?.[1]));
  if (m && !covered) rows.push({ create: true, branch: m[1], base: m[2] ?? null, existing: !m[2] && branches.has(m[1]) });
  return rows;
}
