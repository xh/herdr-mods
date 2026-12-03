// Pure helpers for the Stack dialog. No imports from "herdr": node tests load this file.

// One row per repo on this machine. `space` prefers the repo's main-checkout space.
// Repos with a recent tab come first (newest tab wins), then the rest by name.
export function repoRows(spaceList, spaceRepos, recentTabs, machine) {
  const want = machine ?? null;
  const byRepo = new Map();
  for (const sp of spaceList) {
    if ((sp.machine ?? null) !== want) continue;
    const info = spaceRepos?.[sp.id];
    if (!info?.repo) continue;
    let e = byRepo.get(info.repo);
    if (!e) byRepo.set(info.repo, (e = { repo: info.repo, space: sp.id, isMain: !info.linked, rank: Infinity }));
    else if (!e.isMain && !info.linked) {
      e.space = sp.id;
      e.isMain = true;
    }
    for (const t of sp.tabs ?? []) {
      const i = (recentTabs ?? []).indexOf(t.id);
      if (i >= 0 && i < e.rank) e.rank = i;
    }
  }
  const lc = (s) => s.toLowerCase();
  return [...byRepo.values()]
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : 0) || (lc(a.repo) < lc(b.repo) ? -1 : lc(a.repo) > lc(b.repo) ? 1 : 0))
    .map(({ repo, space }) => ({ repo, space }));
}

// A non-main checkout on the branch means reuse it. A known branch (or one checked out in
// the main checkout) is reused without a new worktree. Otherwise it is created.
export function memberStatus(list, branches, branch) {
  const wt = list.find((c) => !c.main && c.branch === branch);
  if (wt) return { kind: "worktree", path: wt.path };
  if (branches.has(branch)) return { kind: "branch" };
  return { kind: "new" };
}

export function memberArgs(main, branch, base, status) {
  const args = ["--repo", main, "--branch", branch];
  if (status.kind === "worktree") args.push("--existing-branch", "--dest", status.path);
  else if (status.kind === "branch") args.push("--existing-branch");
  else if (base) args.push("--base", base);
  return args;
}

export function tick(sel, repo) {
  if (sel.ticked.includes(repo)) {
    const ticked = sel.ticked.filter((r) => r !== repo);
    const lead = sel.lead === repo ? (ticked[0] ?? null) : sel.lead;
    return { ticked, lead };
  }
  const ticked = [...sel.ticked, repo];
  return { ticked, lead: sel.lead ?? repo };
}

export function setLead(sel, repo) {
  if (!sel.ticked.includes(repo)) return { ticked: [...sel.ticked], lead: sel.lead };
  return { ticked: [...sel.ticked], lead: repo };
}

export function sessionName(stack, repo) {
  return `${stack}-${repo}`.replace(/[^A-Za-z0-9._-]+/g, "-");
}

// What a confirmed warning covers. `join` (the running stack's member repos) makes a changed
// membership need a fresh confirm.
export function stackKey({ name, base, ticked, lead, join }) {
  const key = { name, base, ticked: [...ticked].sort(), lead };
  if (join) key.join = [...join].sort();
  return JSON.stringify(key);
}

// The checkout id `user` sets to build against `lib`'s worktree, or null. Each side is
// { repo, app, gradle, name, uses }: app (build.gradle + client-app), gradle (a build.gradle),
// name (its npm package, for a library), uses (the package names its package.json lists).
// hoist-core pairs with apps only: only an app's settings.gradle reads the checkouts file. Any
// app or library pairs with an npm library it uses, as hoist-chat-kit does with hoist-react.
export function checkoutId(user, lib) {
  if (!user || !lib || user.repo === lib.repo || lib.app) return null;
  if (lib.repo === "hoist-core") return user.app ? "hoist-core" : null;
  if (lib.gradle || !lib.name || lib.name === user.name) return null;
  return user.uses?.includes(lib.name) ? lib.name : null;
}

// XH: one line in every first message, so each agent knows the pairs and the servers exist.
export const CHECKOUTS_LINE =
  "Where a worktree in this stack uses another one's package, it builds against that worktree. Run xh-checkouts show in a worktree to see its pairs. Each app worktree runs its own dev servers with xh-server.";

// `lead.address`, when known, is the lead's hc terminal.
export function helperMessage({ stack, repo, lead }) {
  const at = lead.address ? `, hc terminal ${lead.address}` : "";
  return [
    `You're a helper in stack ${stack}, working in the ${repo} repo.`,
    `The coordinator is the Claude session ${lead.name}, in the ${lead.repo} repo${at}.`,
    "The user talks mainly to the coordinator.",
    "Stand by. Do what the coordinator asks.",
    "Report back to it when you are done or stuck.",
    CHECKOUTS_LINE,
  ].join(" ");
}

export function leadMessage({ stack, repo, helpers, brief }) {
  const lines = [
    `You're coordinating stack ${stack} from the ${repo} repo. The user will talk mainly to you.`,
  ];
  if (helpers.length) {
    lines.push("", "Helpers standing by:");
    for (const h of helpers) lines.push(`- ${h.name} (repo ${h.repo}, worktree ${h.path}, hc terminal ${h.address})`);
    lines.push(
      "",
      "Send a helper a task by its session name, or with hc send and its hc terminal. Helpers report back to you."
    );
    lines.push("", CHECKOUTS_LINE);
  } else {
    lines.push("", "This stack has no helpers. You work alone.");
  }
  const b = (brief ?? "").trim();
  lines.push("", b || "Say you're ready and wait for the user.");
  return lines.join("\n");
}

// Live members of a running stack, one per repo. Tagged terminals win. Without tags, fall back
// to live terminals whose tab name is the stack's session name for a known repo.
export function stackMembers(terminalList, name, repoNames) {
  const live = (terminalList ?? []).filter((t) => t.state === "live");
  const seen = new Set();
  const out = [];
  const add = (repo, role, t, session) => {
    if (!repo || seen.has(repo)) return;
    seen.add(repo);
    out.push({ repo, role, address: t.address, session });
  };
  for (const t of live) {
    const l = t.labels ?? {};
    if (l["xh.stack"] !== name) continue;
    const repo = l["xh.stack.repo"];
    if (!repo) continue;
    add(repo, l["xh.stack.role"] ?? null, t, l["xh.tab-name"] || sessionName(name, repo));
  }
  if (out.length) return out;
  for (const t of live) {
    const tabName = t.labels?.["xh.tab-name"];
    if (!tabName) continue;
    const repo = (repoNames ?? []).find((r) => sessionName(name, r) === tabName);
    if (repo) add(repo, null, t, tabName);
  }
  return out;
}

// Note sent to the lead when helpers join a running stack.
// `paired` lists the pairs the driver set among the new helpers: [{ user, lib }] repo names.
export function joinMessage({ stack, helpers, paired = [] }) {
  const lines = [`More helpers joined stack ${stack}. They stand by for you, the lead.`, ""];
  for (const h of helpers) lines.push(`- ${h.name} (repo ${h.repo}, worktree ${h.path}, hc terminal ${h.address})`);
  lines.push(
    "",
    "Send a helper a task by its session name, or with hc send and its hc terminal. Helpers report back to you.",
    "",
    ...(paired.length ? [`Already paired: ${paired.map((p) => `${p.user} builds against ${p.lib}`).join(", ")}.`] : []),
    "Pair the new worktrees with the rest of the stack. Where a worktree here, app or library, uses another one's package, run xh-checkouts set <package> <that worktree> --dir <the worktree that uses it>. hoist-core pairs with apps only. Then restart the app's servers if they run, with xh-server restart --dir <app worktree>. Do it yourself or ask the helper in that worktree."
  );
  return lines.join("\n");
}

// Terminals on one machine: bare addresses on this computer, `<machine>/` ones on another.
export function onMachine(terminalList, machine) {
  return (terminalList ?? []).filter((t) => {
    const a = t.address ?? "";
    return machine ? a.startsWith(`${machine}/`) : !a.includes("/");
  });
}

// A running stack's lead: the tagged lead, else the member picked in the dialog, else none.
export function memberLead(members, picked) {
  return members.find((m) => m.role === "lead") ?? members.find((m) => m.repo === picked) ?? null;
}

// Tagged members but no tagged lead: a run stopped before its lead started.
export function leadless(members) {
  return members.some((m) => m.role) && !members.some((m) => m.role === "lead");
}

// The untagged members of a running stack, for the driver to tag when new helpers join.
// Without this, the next join would find only the tagged members.
export function untagged(members, lead) {
  return members
    .filter((m) => !m.role)
    .map((m) => ({ address: bareAddress(m.address), repo: m.repo, role: m.repo === lead?.repo ? "lead" : "helper" }));
}

// The dialog's rows plus a row for each member whose repo has none, at the end.
export function withMembers(rows, members) {
  const have = new Set(rows.map((r) => r.repo));
  return [...rows, ...members.filter((m) => !have.has(m.repo)).map((m) => ({ repo: m.repo, space: null }))];
}

// The address a machine's own hc knows: without the `<machine>/` prefix.
export function bareAddress(address) {
  return (address ?? "").replace(/^[^/]+\//, "");
}

// Teardown: the repo's linked checkouts on the stack's branch. Never the main checkout, even
// when it has the branch checked out.
export function teardownTargets(list, name) {
  return (list ?? []).filter((c) => !c.main && c.branch === name).map(({ path, branch }) => ({ path, branch }));
}
