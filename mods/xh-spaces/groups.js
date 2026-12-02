// Space groups and folds for the sidebar. No herdr imports, so Node can test it.
// A row is { w: space, g: git info or null, tree: null for a top row, else a worktree under the row above }.
// The groups file is { groups: [name, ...], repos: { key: name } }, the key being the repo's name
// (the same for a repo and its worktrees), else the space's name.

const URGENT = ["blocked", "done", "working", "idle"];

export function parseGroups(text) {
  if (text === null) return { groups: [], repos: {} };
  const v = JSON.parse(text);
  const ok = v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.groups)
    && v.repos && typeof v.repos === "object" && !Array.isArray(v.repos);
  if (!ok) throw new Error('expected { "groups": [...], "repos": {...} }');
  return { groups: v.groups, repos: v.repos };
}

export const keyOf = (row) => row.g?.name ?? row.w.name;

export function groupOf(row, file) {
  const name = file.repos?.[keyOf(row)];
  return name && file.groups?.includes(name) ? name : null;
}

export function worst(statuses) {
  return URGENT.find((s) => statuses.includes(s)) ?? null;
}

// A top row and the worktree rows right after it.
function units(rows) {
  const out = [];
  for (const r of rows) {
    if (r.tree && out.length) out[out.length - 1].push(r);
    else out.push([r]);
  }
  return out;
}

// Within each machine's block: ungrouped first, then the file's order. Stable otherwise.
export function byGroup(rows, file) {
  const machines = [];
  const rank = (u) => {
    const m = u[0].w.machine ?? null;
    if (!machines.includes(m)) machines.push(m);
    const g = groupOf(u[0], file);
    return [machines.indexOf(m), g === null ? -1 : file.groups.indexOf(g)];
  };
  return units(rows)
    .map((u, i) => ({ u, i, k: rank(u) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i)
    .flatMap((x) => x.u);
}

// What one machine's block shows: group headers and rows, with folds applied.
// The active space shows even inside a fold, so a fold never hides where you are.
export function visible(rows, file, folds, machineKey) {
  const out = [];
  const plain = (r) => ({ kind: "row", r, kids: 0, kidStatus: null, folded: false });
  const all = units(byGroup(rows, file));
  let at = 0;
  while (at < all.length) {
    const group = groupOf(all[at][0], file);
    let end = at;
    while (end < all.length && groupOf(all[end][0], file) === group) end++;
    const mine = all.slice(at, end);
    at = end;
    const groupFolded = group !== null && folds.has(`g:${machineKey}:${group}`);
    if (group !== null) {
      const members = mine.flat();
      out.push({ kind: "group", name: group, count: members.length, status: worst(members.map((r) => r.w.status)), folded: groupFolded });
    }
    for (const [main, ...kids] of mine) {
      if (groupFolded) {
        for (const r of [main, ...kids]) if (r.w.active) out.push(plain(r));
        continue;
      }
      const folded = kids.length > 0 && folds.has(`r:${machineKey}:${keyOf(main)}`);
      out.push({ kind: "row", r: main, kids: kids.length, kidStatus: worst(kids.map((r) => r.w.status)), folded });
      for (const r of kids) if (!folded || r.w.active) out.push(plain(r));
    }
  }
  return out;
}
