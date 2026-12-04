import { exec, panes, run } from "herdr";
import { upServers, xhServerWhy } from "./hoist.js";
import { viaLogin } from "./login.js";

export const STATUS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"];

// Where a space is now: its first terminal's live folder, else where it was made.
export function place(s, all = panes()) {
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

// Home as ~ (git says C:/Users/x where Windows says C:\Users\x).
export const tilde = (path, userHome) => {
  const [p, h] = [path, userHome].map((s) => s.replace(/\\/g, "/"));
  return p.startsWith(h) ? `~${p.slice(h.length)}` : path;
};
// The script's own message from a failed run: its "<tool>: error|needs a decision: ..." line.
// Login-shell noise (prompt plugins, terminal escapes) can surround it.
export const problem = (r) => {
  const lines = `${r.stderr ?? ""}\n${r.stdout ?? ""}`.split("\n").map((l) => l.trim()).filter(Boolean);
  const own = lines.filter((l) => /^(provision-worktree\.sh|xh-worktree): /.test(l)).pop();
  return own ? own.replace(/^[^:]+: (error|usage error|needs a decision): /, "") : lines.pop() || `Setup failed (exit ${r.code}).`;
};
// XH: a run's warnings: stderr lines whose first non-blank text is "WARNING:" (hoist-ai's
// contract, which the xh-worktree helper follows too), without that prefix.
export const warnings = (r) =>
  `${r.stderr ?? ""}`.split("\n").map((l) => l.match(/^\s*WARNING:\s*(.*)$/)?.[1]?.trim()).filter(Boolean);
// XH: what provision() returns when it stopped to show warnings: the dialog stays open.
export const WAIT = Symbol("wait");
// Every checkout of a repo (`git worktree list`), the main one first, then
// the most recently committed: { path, branch, main, at }.
export async function checkouts(repo, on) {
  const list = await git(repo.main, ["worktree", "list", "--porcelain"], on);
  if (!list.ok) return [];
  const refs = await git(repo.main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"], on);
  const when = new Map(refs.out.split("\n").map((l) => l.split("\t")).map(([b, at]) => [b, Number(at) || 0]));
  const out = [];
  for (const block of list.out.split(/\n\n+/)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch, main: out.length === 0, at: branch ? (when.get(branch) ?? 0) : 0 });
  }
  return out.sort((a, b) => b.main - a.main || b.at - a.at);
}

// The space showing a checkout: its first terminal is in it (the deepest checkout wins).
export function spaceOf(path, all, on, spaceList, paneList) {
  const inside = (p, dir) => p === dir || p.startsWith(dir + "/");
  return spaceList.find((s) => (s.machine ?? null) === (on ?? null) && (() => {
    const at = place(s, paneList)?.replace(/\\/g, "/");
    if (!at || !inside(at, path)) return false;
    return !all.some((c) => c.path !== path && c.path.length > path.length && inside(at, c.path));
  })());
}

// XH: @xh/hoist-cli's xh-server, through a login shell so nvm's node is on PATH (here and remote).
function xhServer(args, on, timeout) {
  return exec(...viaLogin(["xh-server", ...args]), { on, timeout });
}

// The Hoist dev servers up in checkout `top`: ["rsbuild", "grails"], [] when none or when it is
// no Hoist app, null when xh-server can't tell (not installed there).
export async function devServers(top, on) {
  const app = await exec("test", ["-f", `${top}/build.gradle`, "-a", "-f", `${top}/client-app/package.json`], { on }).catch(() => ({ code: 1 }));
  if (app.code !== 0) return [];
  try {
    const r = await xhServer(["status", "--json", "--dir", top], on, 30_000);
    return r.code === 0 ? upServers(r.stdout, top) : null;
  } catch {
    return null;
  }
}

export async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? r.stdout ?? "").trim() };
}

// The repo a folder belongs to: its main checkout and name, and whether
// the folder is itself a linked worktree. null outside git.
export async function repoOf(folder, on) {
  const top = await git(folder, ["rev-parse", "--show-toplevel"], on);
  const common = await git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on);
  if (!top.ok || !common.ok) return null;
  const main = common.out.endsWith("/.git") ? common.out.slice(0, -5) : common.out;
  return { top: top.out, main, name: main.split("/").pop(), linked: main !== top.out };
}

// The submodule repos git keeps for a checkout (nested ones too, checked out
// or not): { name, dir, pinned }. `config` is the args that read its
// .gitmodules; `pinned` is the commit its parent records ("" if none).
async function modules(gitDir, config, on, out = [], parent = "") {
  const keys = await git(gitDir, ["--git-dir", gitDir, "config", ...config, "-z", "--get-regexp", "^submodule\\..*\\.path$"], on);
  if (!keys.ok) return out; // no .gitmodules, or no submodules in it
  // -z: "key\nvalue" records ended by NUL, so names and paths may hold spaces.
  for (const record of keys.out.split("\0").filter(Boolean)) {
    const at = record.indexOf("\n");
    const name = record.slice("submodule.".length, at - ".path".length);
    const dir = `${gitDir}/modules/${name}`;
    if (!(await git(gitDir, ["--git-dir", dir, "rev-parse", "--git-dir"], on)).ok) continue; // never checked out
    const pinned = await git(gitDir, ["--git-dir", gitDir, "rev-parse", `HEAD:${record.slice(at + 1)}`], on);
    // Names are only unique within their parent: nested ones carry its name.
    out.push({ name: parent + name, dir, pinned: pinned.ok ? pinned.out : "" });
    if ((await git(gitDir, ["--git-dir", dir, "cat-file", "-e", "HEAD:.gitmodules"], on)).ok) await modules(dir, ["--blob", "HEAD:.gitmodules"], on, out, `${parent + name}/`);
  }
  return out;
}

// The worktree's submodules, and the names of those with commits that exist
// nowhere else: not on a remote, and not the commit the parent pins (git
// fetches that by hash, so it is often on no remote branch here).
export async function submodules(top, on) {
  const gitDir = await git(top, ["rev-parse", "--absolute-git-dir"], on);
  if (!gitDir.ok) throw new Error(gitDir.err || "git rev-parse failed.");
  const mods = await modules(gitDir.out, ["--file", `${top}/.gitmodules`], on);
  const unpushed = [];
  for (const m of mods) {
    const local = await git(gitDir.out, ["--git-dir", m.dir, "rev-list", "-n1", "--all", "--not", "--remotes", ...(m.pinned ? [m.pinned] : [])], on);
    if (!local.ok) throw new Error(local.err || `Couldn't check submodule ${m.name}.`);
    if (local.out) unpushed.push(m.name);
  }
  return { mods, unpushed };
}

// XH: whether deleting a branch loses commits: any on no other branch, tag or remote.
export async function lostCommits(main, branch, on) {
  const r = await git(main, ["rev-list", "-n1", `refs/heads/${branch}`, "--not", `--exclude=${branch}`, "--branches", "--tags", "--remotes"], on);
  return !r.ok || r.out !== "";
}

// Removes checkout `top`, closing its space first. `st` holds what the user was
// already warned about (dirty, unpushed, branchLost) and their deleteBranch choice.
// It stops the checkout's Hoist dev servers before the remove, and sets `st.servers` to them.
// It sets `st.removed` once the worktree is gone, even if the branch delete then fails.
export async function removeCheckout({ main, top, branch, space, on }, st) {
  const status = await git(top, STATUS, on);
  if (!status.ok) return status.err || "git status failed.";
  // git refuses a worktree with submodules unless forced, because their
  // history goes with it. The popup already showed what's at risk; only
  // risk that appeared since it opened gets one more warning.
  const { mods, unpushed } = await submodules(top, on);
  const deleting = st.deleteBranch && branch;
  const lost = deleting ? await lostCommits(main, branch, on) : false;
  const changed = (status.out && !st.dirty) || unpushed.some((name) => !st.unpushed.includes(name)) || (lost && !st.branchLost);
  st.dirty ||= status.out !== "";
  st.unpushed = [...new Set([...st.unpushed, ...unpushed])];
  st.branchLost ||= lost;
  if (changed) return "It changed since this opened. Try again to remove it anyway.";
  // XH: xh-server runs dev servers detached, so they outlive the space and its agents. Stop them
  // first, or they keep their ports and run on from a deleted folder.
  st.servers = (await devServers(top, on)) ?? [];
  if (st.servers.length) {
    const stop = await xhServer(["stop", "--dir", top], on, 90_000).catch((e) => ({ code: 1, stderr: String(e) }));
    if (stop.code !== 0) return `Couldn't stop its dev servers: ${xhServerWhy(stop)}`;
  }
  // Terminals first: a shell sitting in the folder keeps it busy on Windows.
  if (space) run("space.close", { id: space.id, confirmed: true });
  const force = st.dirty || mods.length > 0;
  const r = await git(main, ["worktree", "remove", ...(force ? ["--force"] : []), top], on, 600_000);
  if (!r.ok) return r.err || "git worktree remove failed.";
  st.removed = true;
  if (!deleting) return "";
  // XH: -D, since the dialog already warned about commits that would be lost.
  const d = await git(main, ["branch", "-D", branch], on);
  return d.ok ? "" : `Worktree removed, but deleting branch ${branch} failed: ${d.err}`;
}
