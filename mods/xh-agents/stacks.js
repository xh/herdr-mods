// XH: stacks for the "Grouped by stack" sort. Pure, so it can be tested.
//
// A stack is a set of spaces on one machine. Its name and lead come from the hc labels the
// Stack dialog's driver puts on each agent it starts (xh.stack, xh.stack.repo, xh.stack.role).
// Its spaces are the tagged terminals' spaces, plus any linked worktree space on that machine
// whose branch is the stack's name: the same rule teardown uses. So an agent started by hand in
// a member worktree counts as working on the stack.

// terminals: terminals(). spaces: spaces(). repos: shared "xh.spaceRepos" ({[space id]: {repo, linked}}).
// Returns { stacks: [{key, name, machine, leadSpace, repoOf: Map(space id -> repo)}], spaceStack: Map(space id -> key) }.
export function stackIndex(terminals, spaces, repos = {}) {
  const byKey = new Map();
  for (const t of terminals ?? []) {
    const l = t.labels ?? {};
    const name = l["xh.stack"];
    if (!name || t.state !== "live") continue;
    const machine = (t.address ?? "").includes("/") ? t.address.split("/")[0] : null;
    const key = `${machine ?? ""}/${name}`;
    let s = byKey.get(key);
    if (!s) byKey.set(key, (s = { key, name, machine, leadSpace: null, repoOf: new Map() }));
    // Labels carry ids local to their machine; the app prefixes another machine's ids.
    const local = l["herdr.space"];
    if (!local) continue;
    const space = machine ? `${machine}/${local}` : local;
    if (l["xh.stack.repo"]) s.repoOf.set(space, l["xh.stack.repo"]);
    else if (!s.repoOf.has(space)) s.repoOf.set(space, null);
    if (l["xh.stack.role"] === "lead") s.leadSpace = space;
  }
  for (const sp of spaces ?? []) {
    if (!sp.branch || !repos[sp.id]?.linked) continue;
    const s = byKey.get(`${sp.machine ?? ""}/${sp.branch}`);
    if (s && !s.repoOf.has(sp.id)) s.repoOf.set(sp.id, repos[sp.id].repo ?? null);
  }
  const spaceStack = new Map();
  for (const s of byKey.values()) for (const id of s.repoOf.keys()) if (!spaceStack.has(id)) spaceStack.set(id, s.key);
  // This computer's stacks first, then by machine, then by name.
  const stacks = [...byKey.values()].sort((a, b) =>
    (a.machine ? 1 : 0) - (b.machine ? 1 : 0) || (a.machine ?? "").localeCompare(b.machine ?? "") || a.name.localeCompare(b.name));
  return { stacks, spaceStack };
}

// A stack's agents in display order: the lead's space first, then the rest by repo name. In a
// space, its tagged agent first, then the others in agents() order.
// agents: agents() entries in this stack. repoName(space id) -> string. tagged(address) -> bool.
export function orderMembers(stack, agents, repoName, tagged) {
  const spaceRank = (id) => (id === stack.leadSpace ? 0 : 1);
  return [...agents].sort((x, y) =>
    spaceRank(x.space) - spaceRank(y.space)
    || repoName(x.space).localeCompare(repoName(y.space))
    || (tagged(y.address) ? 1 : 0) - (tagged(x.address) ? 1 : 0)
    || x.seq - y.seq);
}
