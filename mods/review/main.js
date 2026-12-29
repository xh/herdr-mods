// Review panel: changed files on the left, the selected file's diff on the right, for the shown tab's repo.
// Per tab (shared "review.tabs": {open, source, path}), the repo is the tab's dir (from herdr-project, else
// the space's), the space's dir, the focused pane's, or a fixed path.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, h_resizable, v_resizable, resizable_panel, Scrollbar, v_virtual_list, HoverCard, Popover, ScrollHandle, VirtualListScrollHandle } from "gpui-base";
import { spaces, panes, agents, focused, exec, readTextFile, watchFolder, theme, settings, run, nextCommand, shared, setShared, home, pickFolder, openOverlay, notify, layout, props } from "herdr";
import { highlightSteps, langOf, wrapTokens } from "./highlight.js";
import { anchorOf, formatReview, layoutDiff, snippet, wrap } from "./comments.js";
import { LOG_FORMAT, age, clip, parseCommits, parseShortstat } from "./commits.js";
import { resolveLink } from "./mdmodel.js";
import { buildTreeSteps, mergeFiles, parseIgnored, parseListing, sameFiles, sortFiles, treeMove, walkTree } from "./filelist.js";
import { anyRelevant, watchPlan } from "./watchfilter.js";
import { MarkdownParts, parseInRuns } from "./markdown.js";
import Note from "./note.js";
import FontPicker from "./fonts.js";

// Reads that write nothing under .git, so the folder watch doesn't wake itself.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const ROW = 20, HEADER = 28, GUTTER = 10, INDENT = 16, LIST_W = 300, MAX_LINES = 5000, MAX_COLS = 4000;
const COMMITS = 50, FETCH_EVERY = 5 * 60000, STALE = 20000;
// Commit hover cards: the body is cut to this many lines or characters, and scrolls past BODY_H.
const CARD_W = 460, BODY_LINES = 40, BODY_CHARS = 4000, BODY_H = 240;
// Remote git calls never prompt: a missing login or locked key fails instead of hanging.
const NO_PROMPT = ["GIT_TERMINAL_PROMPT=0", "SSH_ASKPASS_REQUIRE=never"];
const COMMIT_FILTERS = [{ id: "all", label: "All commits" }, { id: "unpushed", label: "Unpushed only" }];
// Fonts and sizes from my-settings' Review panel section: a font name or "auto" (Herdr's), and a step up or down for
// the panel's own text (file list, commits, headers). `ui` is that step, read at the top of each render.
let ui = 0;
const ts = (n) => n + ui;
const rowH = () => ROW + 2 * ui;
const pick = (key) => { const v = shared(key); return v && v !== "auto" ? v : null; };
const codeFont = () => pick("review.codeFont") ?? settings().font_family ?? "JetBrains Mono";
const SPACING = { compact: 1.3, normal: 1.46, relaxed: 1.7 };
const spacing = () => SPACING[shared("review.lineSpacing")] ?? SPACING.normal;
const nerd = (glyph, size) => div().font_family("Symbols Nerd Font").text_size(size).child(glyph);
// The bar atop the file list, the commits and the diff.
const header = (t) => h_flex().h(HEADER + 2 * ui).flex_none().pl(10).pr(4).gap(4).items_center().border_b(1).border_color(t.border).text_size(ts(11));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const settle = (p) => p.catch((e) => ({ code: 1, stdout: "", stderr: String(e.message ?? e) }));
const failure = (r) => (r.stderr || r.stdout).trim() || `exited ${r.code}`;
const stamp = (seconds) => {
  const d = new Date(seconds * 1000), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const findBlock = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? findBlock(c, id), null));
// Comment cards: CHAR is the code font's advance at their 11.5px, CARD_PAD their vertical padding plus margin.
const CARD_LINE = 16, CHAR = 7, CARD_PAD = 20, CARD_ACTION = 20, CARD_ICON = 11, CARD_ICON_GAP = 6;
// Diffs up to this many rows are plain children, which take hover and click handlers; longer ones a virtual list.
const PLAIN_MAX = 500;
// XH: file lists up to this many rows are plain children (hover, comment buttons); longer ones a virtual list, which
// builds only the rows on screen. Building ~1000 plain rows runs into Herdr's time limit for one JS run.
const PLAIN_FILES = 300;
// Rainbow levels: a column's connectors and the folder that owns them share a color.
const LEVELS = ["ansi5", "ansi4", "ansi6", "ansi2", "ansi3", "ansi1"];
const level = (t, c) => t[LEVELS[c % LEVELS.length]];
const folderIcon = (open, size) => nerd(open ? "\u{f0dcf}" : "\u{f0256}", size).flex_none();
const SCOPES = [{ id: "uncommitted", label: "Uncommitted", key: "u" }, { id: "branch", label: "Branch", key: "b" }, { id: "unpushed", label: "Unpushed", key: "p" }, { id: "turn", label: "Last turn", key: "t" }];
const SOURCES = [{ id: "tab", label: "Tab" }, { id: "space", label: "Space" }, { id: "pane", label: "Pane" }, { id: "path", label: "Path" }];
const STATE_DIR = `${home()}/.local/state/herdr-project`;
const activeTab = () => spaces().find((s) => s.active)?.tabs.find((c) => c.active);


// The whole worktree (tracked and untracked, minus ignored) as a tree object, without touching the
// real index: a copy of it takes `add -A`, so only changed files are hashed.
async function snapshot(root, on) {
  const git = (args, env = []) => exec("env", [...env, "git", ...args], { cwd: root, on });
  const real = (await git(["rev-parse", "--path-format=absolute", "--git-path", "index"])).stdout.trim();
  const tmp = `/tmp/herdr-review-${root.replace(/[^A-Za-z0-9]/g, "_")}.index`, env = [`GIT_INDEX_FILE=${tmp}`];
  await exec("cp", [real, tmp], { on }).catch(() => null);
  const add = await git(["add", "-A"], env);
  if (add.code !== 0) throw new Error(add.stderr.trim());
  const tree = await git(["write-tree"], env);
  if (tree.code !== 0) throw new Error(tree.stderr.trim());
  return tree.stdout.trim();
}

function numstat(text) {
  const out = {};
  for (const entry of text.split("\0")) {
    const [a, d, ...parts] = entry.split("\t");
    if (parts.length) out[parts.join("\t")] = { add: Number(a) || 0, del: Number(d) || 0 };
  }
  return out;
}


function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) { old = +m[1]; next = +m[2]; return { kind: "@", text: line }; }
    const kind = line[0], text = line.slice(1) || " ";
    if (kind === "-") return { kind, old: old++, text };
    if (kind === "+") return { kind, next: next++, text };
    if (kind === " ") return { kind, old: old++, next: next++, text };
    return { kind: "", text: line };
  });
}

class Panel extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.lastPane = {}; // tab id -> its last focused terminal folder, for the "pane" source
    this.folded = new Set(); this.opened = new Set(); // folded folders of changes; opened ones of all files
    this.files = []; this.sel = 0; this.rows = [];
    this.turns = JSON.parse(localStorage.getItem("turns") ?? "{}"); // JSON [machine, root] -> tree at its latest turn start
    this.agentStatus = {};
    this.projectTabs = {};
    this.fetchedAt = {}; this.stats = {};
    this.md = new MarkdownParts();
    this.listScroll = ScrollHandle.new(); this.listVScroll = VirtualListScrollHandle.new();
    this.watchProjects(cx);
    this.retarget(cx);
    cx.timer.every(10000, (cx) => { this.refresh(cx); this.autoFetch(cx); });
    // pane.go (Alt+arrows) lands here because mod.json is focusable; take the keyboard when it does.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") { this.handle.focus(); cx.notify(); }
        else if (c === "send") await this.send(cx);
        else if (c === "clear") { this.setComments(() => []); cx.notify(); }
        else if (c === "pull") await this.pullWithAgent();
      }
    });
  }

  git(args) { return exec("git", [...READ, ...args], { cwd: this.root, on: this.on }); }

  async base() {
    const sym = await this.git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
    if (sym.code === 0 && sym.stdout.trim()) return sym.stdout.trim();
    for (const b of ["develop", "main", "master"]) {
      for (const ref of [`origin/${b}`, b]) if ((await this.git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).code === 0) return ref;
    }
    return null;
  }

  // herdr-project's tab dirs. A tab it opened with review: true gets the column until someone closes it.
  watchProjects(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        try { this.projectTabs = JSON.parse(await readTextFile(`${STATE_DIR}/state.json`) ?? "{}").tabs ?? {}; } catch {}
        const stored = shared("review.tabs") ?? {};
        const fresh = Object.keys(this.projectTabs).filter((id) => this.projectTabs[id].review && !(id in stored));
        if (fresh.length) setShared("review.tabs", { ...stored, ...Object.fromEntries(fresh.map((id) => [id, { open: true }])) });
        this.retarget(cx); cx.notify();
        try { await watchFolder(STATE_DIR); } catch { await new Promise((done) => cx.timer.after(10000, done)); }
      }
    });
  }

  tabPick(id = activeTab()?.id) { return (shared("review.tabs") ?? {})[id] ?? {}; }

  // Per tab, like the source and the selected file.
  get scope() { return this.tabPick().scope ?? shared("review.defaultScope") ?? "uncommitted"; }

  setTabPick(patch) {
    const id = activeTab()?.id, all = shared("review.tabs") ?? {};
    if (id) setShared("review.tabs", { ...all, [id]: { ...all[id], open: all[id]?.open ?? true, ...patch } });
  }

  async setSource(source, cx) {
    if (source === "path") {
      const path = await pickFolder({ prompt: "Review" });
      if (!path) return;
      this.setTabPick({ source, path });
    } else this.setTabPick({ source });
    this.retarget(cx); cx.notify();
  }

  // The shown tab's pick; "pane" is the last focused terminal's folder (focus on this panel or a mod pane keeps it).
  target() {
    const f = focused(), space = spaces().find((s) => s.active), all = panes(), on = space?.machine ?? null;
    const pane = f?.pane ? all.find((p) => p.pane === f.pane) : null;
    const machine = (address) => (address?.includes("/") ? address.split("/")[0] : null);
    const tab = activeTab()?.id;
    if (pane?.terminal && pane.cwd) this.lastPane[tab] = { cwd: pane.cwd, on: machine(pane.terminal) ?? on };
    else if (!f?.pane && f?.terminal && f.cwd) this.lastPane[tab] = { cwd: f.cwd, on: machine(f.terminal) };
    const pick = this.tabPick(), source = pick.source ?? "tab", tabDir = this.projectTabs[activeTab()?.id]?.dir;
    if (source === "path" && pick.path) return { cwd: pick.path, on: null };
    if (source === "tab" && tabDir) return { cwd: tabDir, on };
    if (source !== "pane" && space?.folder) return { cwd: space.folder, on };
    if (this.lastPane[tab]) return this.lastPane[tab];
    const tabs = new Set(space?.tabs.map((c) => c.id) ?? []), first = all.find((p) => tabs.has(p.tab) && p.terminal && p.cwd);
    return { cwd: first?.cwd || space?.folder, on };
  }

  // Snapshots a repo when an agent working in it starts a turn; "Last turn" diffs against that.
  watchTurns(cx) {
    const all = panes();
    for (const a of agents()) {
      const was = this.agentStatus[a.address];
      this.agentStatus[a.address] = a.status;
      if (a.status !== "working" || was === "working" || was === undefined) continue;
      const cwd = all.find((p) => p.pane === a.pane)?.cwd, on = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (!cwd) continue;
      cx.spawn(async (cx) => {
        try {
          const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
          if (top.code !== 0) return;
          const root = top.stdout.trim(), tree = await snapshot(root, on);
          this.turns[JSON.stringify([on, root])] = { tree, at: Date.now() };
          localStorage.setItem("turns", JSON.stringify(this.turns));
          if (root === this.root && this.scope === "turn") this.refresh(cx, true);
        } catch {}
      });
    }
  }

  // A new folder only matters when it's a different repo: same-repo cds keep the list and selection.
  retarget(cx) {
    const { cwd, on } = this.target(), key = JSON.stringify([cwd, on]);
    if (!cwd || key === this.targetKey) return;
    this.targetKey = key;
    cx.spawn(async (cx) => {
      const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
      if (this.targetKey !== key) return;
      const root = top?.code === 0 ? top.stdout.trim() : null;
      if (root === this.root && on === this.on && root) return;
      this.root = root; this.on = on; this.ignoredKids = {}; this.files = []; this.rows = []; this.open = null; this.branch = null; this.commits = []; this.upstream = null; this.fetchError = null;
      this.error = root ? null : "Not a git repository";
      if (root) this.refresh(cx, true);
      cx.notify();
    });
  }

  refresh(cx, force) {
    if (!this.root) return;
    const context = JSON.stringify([this.root, this.on, this.scope]);
    if (context !== this.context) { this.context = context; this.files = []; this.rows = []; this.open = null; this.error = null; force = true; }
    // A refresh whose task was killed (the engine stops a run that takes too long, skipping its finally) never clears
    // `loading`: one that old is taken for dead.
    if (this.loading && Date.now() - this.loadingAt < STALE) { this.again = true; return; }
    this.loading = true; this.loadingAt = Date.now(); this.again = false;
    cx.spawn(async (cx) => {
      try {
        this.branch = (await this.git(["branch", "--show-current"])).stdout.trim() || "detached";
        await this.loadCommits();
        const hasHead = (await this.git(["rev-parse", "--verify", "--quiet", "HEAD"])).code === 0;
        let from = hasHead ? "HEAD" : null, to = null;
        this.baseRef = null;
        if (this.scope === "turn") {
          const turn = this.turns[JSON.stringify([this.on, this.root])];
          if (!turn) { this.files = []; this.rows = []; this.error = "No turn recorded yet: one starts when an agent in this repo begins working"; return; }
          from = turn.tree; to = await snapshot(this.root, this.on); this.turnAt = turn.at;
        }
        if (this.scope === "branch") {
          this.baseRef = await this.base();
          const mb = this.baseRef && await this.git(["merge-base", this.baseRef, "HEAD"]);
          if (!mb || mb.code !== 0) { this.files = []; this.rows = []; this.error = this.baseRef ? `No merge-base with ${this.baseRef}` : "No base branch found"; return; }
          from = mb.stdout.trim();
        }
        // XH: commits only, from where the upstream and HEAD part to HEAD. A branch never pushed counts from its base,
        // as Branch does. With `to` set, untracked files stay out.
        if (this.scope === "unpushed") {
          if (!hasHead) { this.files = []; this.rows = []; this.error = "No commits yet"; return; }
          if (!this.remotes.length) { this.files = []; this.rows = []; this.error = "This repo has no remote"; return; }
          this.baseRef = this.upstream?.name ?? await this.base();
          const mb = this.baseRef && await this.git(["merge-base", this.baseRef, "HEAD"]);
          if (!mb || mb.code !== 0) { this.files = []; this.rows = []; this.error = this.baseRef ? `No merge-base with ${this.baseRef}` : "No upstream or base branch found"; return; }
          // HEAD's hash, not its name: a new commit then counts as a new range and reloads the shown diff.
          from = mb.stdout.trim(); to = (await this.git(["rev-parse", "HEAD"])).stdout.trim();
        }
        let files = [];
        if (this.scope === "files") {
          from = null;
          const all = await this.git(["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
          if (all.code !== 0) throw new Error(all.stderr);
          for (const path of new Set(all.stdout.split("\0").filter(Boolean))) files.push({ path, status: "", add: 0, del: 0 });
          // XH: ignored files too, when asked. Git lists an ignored folder as one entry without descending into it, and
          // an opened one lists one level (capped), so node_modules never floods the list.
          if (this.showIgnored) {
            const ig = await this.git(["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"]);
            if (ig.code === 0) files = mergeFiles(files, parseIgnored(ig.stdout));
            for (const [dir, kids] of Object.entries(this.ignoredKids ?? {})) if (this.opened.has(dir)) files = mergeFiles(files, kids);
          }
        } else if (from) {
          const range = to ? [from, to] : [from];
          const names = await this.git(["diff", ...range, "--name-status", "-z", "--no-renames"]);
          if (names.code !== 0) throw new Error(names.stderr);
          const stats = numstat((await this.git(["diff", ...range, "--numstat", "-z", "--no-renames"])).stdout);
          const parts = names.stdout.split("\0").filter(Boolean);
          for (let i = 0; i + 1 < parts.length; i += 2) files.push({ path: parts[i + 1], status: parts[i][0], ...(stats[parts[i + 1]] ?? { add: 0, del: 0 }) });
        }
        if (!to && this.scope !== "files") {
          const untracked = await this.git(["ls-files", "--others", "--exclude-standard", "-z"]);
          for (const path of untracked.stdout.split("\0").filter(Boolean)) files.push({ path, status: "A", fresh: true, add: 0, del: 0 });
        }
        // XH: a repo-wide list (Files) can run to thousands of paths. Herdr kills a JS run past ~50-70ms, which skips
        // the finally below and leaves "Loading…" up for good, so each costly step gets a run of its own.
        const pause = () => new Promise((done) => cx.timer.after(0, done));
        await pause();
        files = sortFiles(files);
        // The shown file's content too: an edit the list can't see (an untracked file, all files mode, a change that
        // keeps the line counts) still reloads it. A snapshot's diff (Last turn) already moves with the file.
        // XH: read the tab's pick once. tabPick() asks Herdr for every space, and once per file in a repo-wide list
        // that alone runs past Herdr's time limit.
        const wanted = this.tabPick().file ?? this.open;
        const shown = files.find((f) => f.path === wanted) ?? files.find((f) => !f.dir && !f.more);
        const stamp = !to && shown ? `${shown.path}\0${(await this.git(["hash-object", "--", shown.path])).stdout.trim()}` : null;
        const edited = stamp !== null && stamp !== this.shownStamp;
        this.shownStamp = stamp;
        if (this.context !== context) return;
        await pause();
        const same = sameFiles(files, this.files);
        if (same) files = this.files;
        else {
          const steps = buildTreeSteps(files, 1500);
          let step;
          while (!(step = steps.next()).done) await pause();
          await pause();
          this.fileTree = step.value;
        }
        if (this.context !== context) return;
        const changed = force || edited || from !== this.from || to !== this.to || !same;
        this.from = from; this.to = to; this.files = files; this.error = null;
        const pick = this.tabPick().file ?? this.open;
        const at = files.findIndex((f) => f.path === pick);
        this.sel = at >= 0 ? at : Math.max(0, files.findIndex((f) => !f.dir && !f.more));
        this.watch(cx);
        if (changed) await this.load(context, cx);
      } catch (e) { if (this.context === context) this.error = String(e.message ?? e); }
      finally { this.loading = false; if (this.again) this.refresh(cx); cx.notify(); }
    });
  }

  // The branch's last commits, which of them no remote has, and how it stands against its upstream.
  async loadCommits() {
    this.remotes = (await this.git(["remote"])).stdout.split("\n").filter(Boolean);
    const log = await this.git(["log", "-n", String(COMMITS), LOG_FORMAT]);
    if (log.code !== 0) { this.commits = []; this.upstream = null; return; }
    const unpushed = await this.git(["rev-list", "-n", String(COMMITS), "HEAD", "--not", "--remotes"]);
    this.commits = parseCommits(log.stdout, unpushed.stdout);
    const up = await this.git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    if (up.code !== 0) { this.upstream = null; return; }
    const counts = await this.git(["rev-list", "--left-right", "--count", "@{u}...HEAD"]);
    const [behind, ahead] = counts.stdout.trim().split(/\s+/).map(Number);
    this.upstream = { name: up.stdout.trim(), ahead, behind };
  }

  gitRemote(args) {
    return settle(exec("env", [...NO_PROMPT, "git", ...args], { cwd: this.root, on: this.on, timeout: 120000 }));
  }

  hcSend(address, text) { return settle(exec("hc", ["send", address, text], { timeout: 120000 })); }

  // A copy keeps running while its block is hidden; only fetch for a panel on screen.
  get shown() { return !findBlock(layout(), "review")?.hidden; }

  autoFetch(cx) {
    if (this.root && this.remotes?.length && this.shown && Date.now() - (this.fetchedAt[this.repoKey] ?? 0) > FETCH_EVERY) this.remote("fetch", cx);
  }

  // One fetch, push or pull at a time; the panel refreshes after each.
  remote(op, cx) {
    if (this.busy || !this.root) return;
    this.busy = op; cx.notify();
    // The caller's cx is dead after an await; the spawned one isn't.
    cx.spawn(async (cx) => {
      try { await this[op](this.repoKey); }
      finally { this.busy = null; this.refresh(cx); cx.notify(); }
    });
  }

  async fetch(key) {
    const r = await this.gitRemote(["fetch", "--all", "--quiet"]);
    this.fetchedAt[key] = Date.now();
    this.fetchError = r.code === 0 ? null : failure(r);
    return r.code === 0;
  }

  async push(key) {
    const remote = this.remotes.includes("origin") ? "origin" : this.remotes[0];
    const r = await this.gitRemote(this.upstream ? ["push"] : ["push", "-u", remote, "HEAD"]);
    if (r.code === 0) { notify({ title: "Review", body: `Pushed ${this.branch}`, level: "success" }); return; }
    notify({ title: "Review: push failed", body: failure(r), level: "error" });
    await this.fetch(key);
  }

  // Fast-forwards itself; a diverged branch goes to the tab's agent, after a confirm.
  async pull(key) {
    if (!(await this.fetch(key))) { notify({ title: "Review: fetch failed", body: this.fetchError, level: "error" }); return; }
    await this.loadCommits();
    const up = this.upstream;
    if (!up?.behind) { notify({ title: "Review", body: "Already up to date", level: "info" }); return; }
    if (!up.ahead) {
      const r = await this.gitRemote(["merge", "--ff-only", "@{u}"]);
      notify(r.code === 0 ? { title: "Review", body: `Pulled ${plural(up.behind, "commit")} from ${up.name}`, level: "success" } : { title: "Review: pull failed", body: failure(r), level: "error" });
      return;
    }
    const agent = this.agent();
    if (!agent) { notify({ title: "Review", body: `${this.branch} has diverged from ${up.name}, and there's no agent in this tab to pull and resolve conflicts`, level: "warning" }); return; }
    const rebase = (await this.git(["config", "--get", "pull.rebase"])).stdout.trim();
    const who = agent.title || agent.address;
    this.pendingPull = { key, agent: agent.address, who, up, branch: this.branch, rebase: Boolean(rebase) && rebase !== "false" };
    openOverlay({ mod: "confirm", kind: "dialog", width: 400, height: 190, props: {
      title: this.pendingPull.rebase ? `Rebase ${plural(up.ahead, "local commit")} onto ${up.name}?` : `Merge ${up.name} into ${this.branch}?`,
      detail: `${up.name} has ${plural(up.behind, "new commit")}. ${who} will pull and resolve any conflicts.`,
      command: { name: "review.pull" },
    } });
  }

  async pullWithAgent() {
    const p = this.pendingPull;
    this.pendingPull = null;
    if (!p || p.key !== this.repoKey) return;
    const text = `In ${this.root}, ${p.branch} has diverged from ${p.up.name} (${plural(p.up.behind, "new upstream commit")}, ${plural(p.up.ahead, "local commit")}). `
      + `Run \`git pull\` (it will ${p.rebase ? "rebase" : "merge"}), resolve any conflicts so both sides' changes survive, and finish the ${p.rebase ? "rebase" : "merge"}. `
      + "Then summarize what conflicted and how you resolved it. Don't push.";
    const r = await this.hcSend(p.agent, text);
    notify(r.code === 0 ? { title: "Review", body: `Asked ${p.who} to pull ${p.up.name}`, level: "success" } : { title: "Review: send failed", body: failure(r), level: "error" });
  }

  loadStat(hash, cx) {
    if (hash in this.stats) return;
    this.stats[hash] = null;
    cx.spawn(async (cx) => { this.stats[hash] = parseShortstat((await this.git(["show", "--shortstat", "--format=", hash])).stdout); cx.notify(); });
  }

  pill(id, label, color, tip, op, t) {
    const mine = this.busy === op;
    return div().id(id).flex_none().px(5).h(18).flex().items_center().rounded(4).text_color(color).tooltip(tip)
      .when(!this.busy, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.remote(op, cx)))
      .when(Boolean(this.busy) && !mine, (e) => e.opacity(0.5))
      .child(mine ? "…" : label);
  }

  // A shared value, like the file list's view, so it sticks across reloads.
  get commitFilter() { return shared("review.commitFilter") ?? "all"; }

  // A settings icon opening a menu of `sections` ({title?, items}), each item {id, label, key?, on, act, keep?} checked
  // where `on`. Picking an item closes the menu, unless it's a `keep` toggle you may flip along with others.
  settingsMenu(id, sections, t) {
    const item = (o) => h_flex().id(`${id}-${o.id}`).h(24).px(6).gap(6).items_center().rounded(4).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { if (!o.keep) this.menuOpen = null; o.act(cx); cx.notify(); })
      .child(div().w(14).flex_none().text_color(t.accent).child(o.on ? nerd("\u{f012c}", 13) : ""))
      .child(div().flex_1().child(o.label))
      .when(Boolean(o.key), (e) => e.child(div().flex_none().text_color(t.dim).child(o.key)));
    const section = (s, i) => v_flex().when(i > 0, (e) => e.mt(4).pt(4).border_t(1).border_color(t.border))
      .when(Boolean(s.title), (e) => e.child(div().px(6).py(2).text_size(ts(10.5)).text_color(t.dim).child(s.title)))
      .children(s.items.map(item));
    return Popover.new(`${id}-menu`).anchor("top_right").open(this.menuOpen === id)
      .on_open_change((open, cx) => { this.menuOpen = open ? id : null; cx.notify(); })
      .trigger(div().id(id).flex_none().w(22).h(20).flex().items_center().justify_center().rounded(4).cursor_pointer().tooltip("Options")
        .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).child(nerd("\u{f01d9}", 13)))
      .content(v_flex().w(180).p(4).rounded(6).border(1).border_color(t.border).bg(t.popover).shadow_lg().text_size(ts(11.5))
        .children(sections.map(section)));
  }

  commitsPanel(t) {
    const now = Date.now() / 1000, up = this.upstream, all = this.commits ?? [], remotes = this.remotes?.length > 0;
    const commits = this.commitFilter === "unpushed" ? all.filter((c) => !c.pushed) : all;
    const none = !all.length ? "No commits yet" : !commits.length ? "Everything is pushed" : null;
    const fetched = this.fetchedAt[this.repoKey];
    const fetchTip = this.fetchError ? `Fetch failed: ${this.fetchError}` : fetched ? `Fetch (last ${age((Date.now() - fetched) / 1000)} ago)` : "Fetch";
    return v_flex().size_full().min_h(0).text_size(ts(11.5))
      .child(header(t)
        .child(div().flex_none().font_semibold().child("Commits"))
        .when(Boolean(up), (e) => e.child(div().min_w(0).ml(4).truncate().text_size(ts(10)).text_color(t.dim).child(up.name)))
        .when(!up && Boolean(this.root) && !remotes, (e) => e.child(div().flex_none().ml(4).text_size(ts(10)).text_color(t.dim).child("no remote")))
        .when(this.commitFilter === "unpushed", (e) => e.child(div().flex_none().text_size(ts(10)).text_color(t.dim).child("· unpushed")))
        .child(div().flex_1())
        .when(Boolean(up), (e) => e
          .when(up.behind > 0, (e) => e.child(this.pill("rv-pull", `↓${up.behind}`, t.ansi3, `Pull ${plural(up.behind, "commit")} from ${up.name}`, "pull", t)))
          .when(up.ahead > 0, (e) => e.child(this.pill("rv-push", `↑${up.ahead}`, t.accent, `Push ${plural(up.ahead, "commit")} to ${up.name}`, "push", t))))
        .when(!up && remotes && all.length > 0, (e) => e.child(this.pill("rv-push", "Publish", t.accent, `Push ${this.branch} and track it`, "push", t)))
        .when(remotes, (e) => e.child(this.pill("rv-fetch", nerd("\u{f0450}", 13), this.fetchError ? t.blocked : t.dim, fetchTip, "fetch", t)))
        .child(div().w(1).h(14).mx(3).flex_none().bg(t.border))
        .child(this.settingsMenu("rv-commits", [{ title: "Show", items: COMMIT_FILTERS.map((f) => (
          { id: f.id, label: f.label, on: this.commitFilter === f.id, act: () => setShared("review.commitFilter", f.id) })) }], t)))
      .child(v_flex().id("review-commits").flex_1().min_h(0).overflow_y_scrollbar().on_size_change(this.measure("commitsW"))
        .when(Boolean(none) && Boolean(this.root), (e) => e.child(div().p(12).text_color(t.dim).child(none)))
        .children(commits.map((c) => this.commitRow(c, t, now))));
  }

  commitRow(c, t, now) {
    // The card opens off the row's right edge, and a HoverCard shrinks to its trigger: size rows to the list.
    const row = h_flex().id(`cm-${c.hash}`).when(Boolean(this.commitsW), (e) => e.w(this.commitsW)).h(rowH()).flex_none().px(10).gap(8).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      // Only the last hovered commit builds its card: building all fifty every render is wasted work.
      .on_hover((on, cx) => { if (on && this.hoverCommit !== c.hash) { this.hoverCommit = c.hash; this.loadStat(c.hash, cx); cx.notify(); } })
      .child(div().size(7).flex_none().rounded(4).when(c.pushed, (e) => e.bg(t.ansi2)).when(!c.pushed, (e) => e.border(1).border_color(t.accent)))
      .child(div().flex_1().min_w(0).truncate().text_color(c.pushed ? t.muted : t.foreground).child(c.subject))
      .child(div().flex_none().text_size(ts(11)).text_color(t.dim).child(age(now - c.time)));
    return HoverCard.new(`cmh-${c.hash}`).open_delay(500).anchor("left_center")
      .trigger(row).content(this.hoverCommit === c.hash ? this.pointed(this.commitCard(c, t, now), t) : div());
  }

  // An on_size_change handler keeping an element's width in this[w], and its height in this[h] when given.
  // Sizes come back zoomed; layout units are not.
  measure(w, h) {
    return (size, cx) => {
      const zoom = settings().zoom ?? 1, sw = Math.round(size.width / zoom), sh = Math.round(size.height / zoom);
      if (sw === this[w] && (!h || sh === this[h])) return;
      this[w] = sw;
      if (h) this[h] = sh;
      cx.notify();
    };
  }

  // A caret on the card's left edge, toward its row. Reversed so the caret paints over the card's border.
  pointed(card, t) {
    const caret = (color) => svg("mods/review/caret.svg").absolute().text_color(color);
    return h_flex().w(CARD_W + 7).flex_row_reverse().items_center().child(card)
      .child(div().relative().w(8).h(16).mr(-1).flex_none()
        .child(caret(t.border).left(0).top(0).w(8).h(16))
        .child(caret(t.popover).left(1.4).top(0.4).w(7.6).h(15.2)));
  }

  commitCard(c, t, now) {
    const stat = this.stats[c.hash], body = clip(c.body, BODY_LINES, BODY_CHARS);
    const meta = (label, value) => h_flex().items_start().gap(8).child(div().w(70).flex_none().text_color(t.dim).child(label)).child(div().flex_1().min_w(0).child(value));
    return v_flex().w(CARD_W).flex_none().p(12).gap(10).rounded(6).border(1).border_color(t.border).bg(t.popover).shadow_lg().text_size(ts(11.5)).text_color(t.foreground)
      // An explicit width: wrapped text otherwise widens the card past CARD_W.
      .child(div().w(CARD_W - 26).font_semibold().text_size(ts(12.5)).child(c.subject))
      .child(v_flex().gap(3)
        .child(meta("Commit", div().font_family(codeFont()).text_size(ts(11)).child(c.hash)))
        .child(meta("Author", `${c.author} <${c.email}>`))
        .child(meta("Date", `${stamp(c.at)} · ${age(now - c.at)} ago`))
        .when(c.committer !== c.author, (e) => e.child(meta("Committer", c.committer)))
        .when(c.refs.length > 0, (e) => e.child(meta("Refs", div().text_color(t.ansi4).child(c.refs.join(", ")))))
        .child(meta("Changes", stat
          ? h_flex().gap(6).child(plural(stat.files, "file")).child(div().text_color(t.ansi10).child(`+${stat.add}`)).child(div().text_color(t.ansi9).child(`−${stat.del}`))
          : div().text_color(t.dim).child("…")))
        .when(!c.pushed, (e) => e.child(meta("Status", div().text_color(t.accent).child("Not pushed")))))
      .when(Boolean(c.body), (e) => e.child(v_flex().id(`cmb-${c.hash}`).max_h(BODY_H).overflow_y_scrollbar().pt(10).border_t(1).border_color(t.border).text_color(t.muted)
        .children(body.lines.map((l) => div().min_h(15).child(l || " ")))
        .when(body.more > 0, (e) => e.child(div().pt(6).text_color(t.dim).child(`… ${plural(body.more, "more line")}`)))));
  }

  watch(cx) {
    if (this.on || this.watched === this.root) return;
    const root = this.watched = this.root;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === root) {
          const paths = await watchFolder(root);
          if (this.watched === root && await this.worthRefresh(root, paths)) this.refresh(cx);
        }
      } catch { this.watched = null; }
    });
  }

  // XH: skip wakes where every changed path is git-ignored (Herdr's own state files, build output). See watchfilter.js.
  async worthRefresh(root, paths) {
    const plan = watchPlan(root, paths);
    if (plan.refresh) return true;
    if (!plan.check.length) return false;
    const r = await exec("git", [...READ, "check-ignore", "--", ...plan.check], { cwd: root }).catch(() => null);
    return !r || anyRelevant(plan.check, r.stdout, r.code);
  }

  async load(context, cx) {
    const file = this.files[this.sel];
    this.open = file?.path ?? null;
    // A reload of the same markdown file keeps the rendered doc up until the new text is parsed.
    const mdKey = file ? JSON.stringify([this.root, this.on, file.path]) : null;
    if (mdKey !== this.mdKey) {
      this.mdKey = mdKey;
      this.mdText = this.mdChunks = this.mdParsed = null;
      this.syncMd(cx);
    }
    if (!file) { this.setLines([]); return; }
    let lines;
    let plain = false;
    try {
      if (this.scope === "files") {
        const text = await readTextFile(`${this.root}/${file.path}`, { on: this.on }).catch(() => null);
        if (text === null) lines = ["Cannot read this file"];
        else if (text.includes("\0")) lines = ["Binary file"];
        else { lines = text.replace(/\n$/, "").split("\n"); plain = true; }
      } else if (file.fresh) {
        const text = await readTextFile(`${this.root}/${file.path}`, { on: this.on }).catch(() => null);
        if (text === null) lines = ["Cannot read this file"];
        else if (text.includes("\0")) lines = ["Binary file"];
        else { const body = text.replace(/\n$/, "").split("\n"); lines = [`@@ -0,0 +1,${body.length} @@ new file`, ...body.map((l) => `+${l}`)]; }
      } else {
        const r = await this.git(["diff", this.from, ...(this.to ? [this.to] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", file.path]);
        if (r.code !== 0) throw new Error(r.stderr.trim());
        const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
        lines = first >= 0 ? all.slice(first) : [/^Binary files/m.test(r.stdout) ? "Binary file changed" : "No text changes (mode or whitespace only)"];
      }
    } catch (e) { lines = [`Cannot show this diff: ${e.message ?? e}`]; }
    const md = langOf(file.path) === "markdown" ? await this.fileText(file).catch((e) => `*Cannot read this file: ${e.message ?? e}*`) : null;
    if (this.context !== context || this.open !== file.path) return;
    this.setLines(lines, plain);
    // Highlighting and parsing in slices, with a break between: one long run gets the task killed.
    const pause = async () => { await new Promise((done) => cx.timer.after(0, done)); return this.context === context && this.open === file.path; };
    for (const _ of highlightSteps(this.rows, file.path, 400)) if (!(await pause())) return;
    this.mdText = md;
    await this.parseMd(cx);
  }

  // Parses the open markdown file, when rendered markdown is on and this text isn't parsed yet.
  async parseMd(cx) {
    const text = this.mdText;
    if (!this.markdown || this.mdParsed === text) return;
    const run = this.mdRun = {};
    const list = text ? await parseInRuns(text, cx, () => this.mdRun === run && this.mdText === text) : [];
    if (!list) return;
    this.mdParsed = text;
    this.mdChunks = list;
    this.syncMd(cx);
  }

  // Rendered markdown is in views of its own, so this panel's frequent renders don't rebuild it.
  syncMd(cx) {
    this.mdSent = {
      width: (this.viewW ?? 600) - 60, fontSize: this.fontSize, textFont: pick("review.textFont"), codeFont: codeFont(),
      lineHeight: spacing(), token: (tk) => this.token(tk, theme()), onLink: (href, cx) => this.followLink(href, cx),
    };
    this.md.set(cx, this.mdChunks ?? null, this.mdSent);
  }

  // Web links open in the browser; relative ones select that file when the list has it.
  followLink(href, cx) {
    if (/^https?:\/\//.test(href)) { cx.open_url(href); return; }
    const target = resolveLink(this.open ?? "", href);
    if (!target) return;
    const i = this.files.findIndex((f) => f.path === target);
    if (i >= 0) this.pick(i, cx);
    else notify({ title: "Review", body: `${target} isn't in the file list${this.scope === "files" ? "" : ": switch to files (a)"}`, level: "info" });
  }

  // A file's text at the end of the shown range: the working tree, the turn's snapshot, or the old side once deleted.
  async fileText(file) {
    const ref = file.status === "D" ? this.from : this.to;
    if (!ref) return readTextFile(`${this.root}/${file.path}`, { on: this.on });
    const r = await this.git(["show", `${ref}:${file.path}`]);
    if (r.code !== 0) throw new Error(r.stderr.trim());
    return r.stdout;
  }

  // plain: a file's own lines rather than a diff, numbered on the new side only.
  setLines(lines, plain = false) {
    const capped = lines.slice(0, MAX_LINES).map((l) => (l.length > MAX_COLS ? l.slice(0, MAX_COLS) + "…" : l));
    this.rows = plain ? capped.map((text, i) => ({ kind: " ", next: i + 1, text: text || " " })) : diffRows(capped);
    if (lines.length > MAX_LINES) this.rows.push({ kind: "", text: `… ${lines.length - MAX_LINES} more lines` });
    // A new or deleted file has no lines on one side: drop that number column.
    this.numbered = { old: this.rows.some((r) => r.old !== undefined), next: this.rows.some((r) => r.next !== undefined) };
    // Number columns as wide as this diff's largest line number (at least 2 digits), plus slack and padding.
    const most = Math.max(0, ...this.rows.map((r) => Math.max(r.old ?? 0, r.next ?? 0)));
    this.digits = Math.max(2, String(most).length);
    this.longest = Math.max(0, ...capped.map((l) => l.length));
  }

  pick(i, cx) {
    if (!this.files.length) return;
    this.cursorDir = null;
    // A "… N more" row takes the cursor but has nothing to show.
    if (this.files[i]?.more) { this.sel = i; cx.notify(); return; }
    this.sel = Math.max(0, Math.min(this.files.length - 1, i));
    this.setTabPick({ file: this.files[this.sel].path });
    const context = this.context;
    cx.spawn(async (cx) => { await this.load(context, cx); cx.notify(); });
    cx.notify();
  }

  // The diff menu's text settings (also in my-settings): fonts open a picker; the rest pick in place.
  textMenu() {
    const fontItem = (id, label, key) => ({ id, label, key: pick(key) ?? "Herdr's", on: false,
      act: () => openOverlay({ mod: "review", kind: "popup", at: "pointer", width: 280, height: 340, props: { fonts: key } }) });
    const size = shared("review.fontSize"), step = (by) => setShared("review.fontSize", Math.max(8, Math.min(32, this.fontSize + by)));
    const choose = (key, value, id, label) => ({ id, label, on: (shared(key) ?? (key === "review.panelSize" ? 0 : "normal")) === value, keep: true, act: () => setShared(key, value) });
    return [
      { title: "Fonts", items: [fontItem("code-font", "Code font", "review.codeFont"), fontItem("text-font", "Text font", "review.textFont")] },
      { title: `Text size: ${this.fontSize}`, items: [
        { id: "size-auto", label: "Match Herdr", on: typeof size !== "number", keep: true, act: () => setShared("review.fontSize", "auto") },
        { id: "size-down", label: "Smaller", on: false, keep: true, act: () => step(-1) },
        { id: "size-up", label: "Larger", on: false, keep: true, act: () => step(1) },
      ] },
      { title: "Line spacing", items: Object.keys(SPACING).map((k) => choose("review.lineSpacing", k, `spacing-${k}`, k[0].toUpperCase() + k.slice(1))) },
      { title: "Panel text", items: [[-1, "Smaller"], [0, "Normal"], [1, "Larger"], [2, "Largest"]].map(([v, l]) => choose("review.panelSize", v, `panel-${v}`, l)) },
    ];
  }

  // Starts over (the toolbar's reload, r): drops a stuck refresh or git action and the repo it knew, then loads afresh.
  recover(cx) {
    this.loading = this.again = false;
    this.busy = null;
    this.targetKey = this.context = this.root = null;
    this.retarget(cx);
    cx.notify();
  }

  setScope(id, cx) {
    if (this.scope === id) return;
    this.setTabPick({ scope: id });
    this.refresh(cx);
  }

  // Between the repo's files and its changes, back in the change scope it left.
  toggleFiles(cx) {
    if (this.scope !== "files") { this.setTabPick({ changes: this.scope }); this.setScope("files", cx); }
    else this.setScope(this.tabPick().changes ?? shared("review.defaultScope") ?? "uncommitted", cx);
  }

  // The file list's view is a my-settings value, shared so the dialog and the toggle agree.
  // All files is always a tree, its folders starting folded: a flat list of a whole repo is too long to use.
  get tree() { return this.scope === "files" || shared("review.view") === "tree"; }

  toggleDir(path, cx) {
    const set = this.scope === "files" ? this.opened : this.folded;
    const ignored = this.scope === "files" && this.treeOf().find((x) => x.dir && x.path === path)?.ignored;
    set.has(path) ? set.delete(path) : set.add(path);
    this.foldVersion = (this.foldVersion ?? 0) + 1;
    if (ignored && set.has(path)) this.loadIgnored(path, cx);
  }

  // XH: one level of an opened ignored folder, listed once and kept until the repo changes.
  loadIgnored(path, cx) {
    if (this.ignoredKids[path]) return;
    const root = this.root;
    cx.spawn(async (cx) => {
      const r = await exec("ls", ["-1ApL", path], { cwd: root, on: this.on }).catch(() => null);
      if (this.root !== root) return;
      this.ignoredKids[path] = parseListing(path, r?.stdout ?? "");
      this.refresh(cx);
    });
  }

  get showIgnored() { return shared("review.ignored") === true; }

  toggleIgnored(cx) {
    setShared("review.ignored", !this.showIgnored);
    this.refresh(cx);
  }

  // The scope once, not per folder: it reads the shown tab, which isn't cheap.
  // XH: the tree is built once per file list (refresh does it in steps) and walked again only when its list, scope or
  // folds change, not on every render.
  treeOf() {
    const browsing = this.scope === "files", set = browsing ? this.opened : this.folded;
    if (this.fileTree?.files !== this.files) this.fileTree = buildTreeSteps(this.files, Infinity).next().value;
    const memo = this.treeMemo;
    if (memo?.tree === this.fileTree && memo.browsing === browsing && memo.folds === this.foldVersion) return memo.items;
    const items = walkTree(this.fileTree, { has: (path) => set.has(path) !== browsing });
    this.treeMemo = { tree: this.fileTree, browsing, folds: this.foldVersion, items };
    return items;
  }

  // File indexes in the order the list shows them.
  order() {
    return this.tree ? this.treeOf().filter((x) => !x.dir).map((x) => x.i) : this.files.map((_f, i) => i);
  }

  // XH: in the tree the cursor moves over folders too (cursorDir: the folder it's on, else the selected file), so the
  // keys reach closed folders and can open and close them. Flat lists move over files as before.
  step(by, cx) {
    if (this.tree) { this.treeKey(by, cx); return; }
    const order = this.order();
    if (!order.length) return;
    const at = order.indexOf(this.sel);
    this.pick(order[Math.max(0, Math.min(order.length - 1, at < 0 ? 0 : at + by))], cx);
    this.scrollList(Math.max(0, order.indexOf(this.sel)));
  }

  scrollList(index) { (this.listVirtual ? this.listVScroll : this.listScroll).scroll_to_item(index); }

  // A virtual list's click (its rows can't hold handlers): "d<path>" a folder, "f<index>" a file.
  listClick(key, cx) {
    if (key[0] === "d") { const path = key.slice(1); this.cursorDir = path; this.toggleDir(path, cx); cx.notify(); }
    else this.pick(Number(key.slice(1)), cx);
  }

  treeKey(move, cx) {
    const items = this.treeOf();
    const at = items.findIndex((x) => (this.cursorDir != null ? x.dir && x.path === this.cursorDir : !x.dir && x.i === this.sel));
    const r = treeMove(items, at, move);
    if (!r) return;
    if (r.toggle) { this.cursorDir = r.toggle; this.toggleDir(r.toggle, cx); cx.notify(); return; }
    const x = items[r.to];
    if (x.dir) { this.cursorDir = x.path; cx.notify(); } else this.pick(x.i, cx);
    this.scrollList(r.to);
  }


  toggleTree(cx) {
    setShared("review.view", this.tree ? "flat" : "tree");
    cx.notify();
  }

  get wrap() { return shared("review.wrap") === true; }

  toggleWrap(cx) {
    setShared("review.wrap", !this.wrap);
    cx.notify();
  }

  get numbers() { return shared("review.numbers") !== false; }

  // Markdown files show rendered instead of as a diff.
  get markdown() { return shared("review.markdown") === true; }

  toggleMarkdown(cx) {
    setShared("review.markdown", !this.markdown);
    if (this.mdText) cx.spawn(async (cx) => this.parseMd(cx));
    cx.notify();
  }

  toggleNumbers(cx) {
    setShared("review.numbers", !this.numbers);
    cx.notify();
  }

  // Diff and rendered markdown text size: our own setting, else Herdr's font size.
  get fontSize() {
    const v = shared("review.fontSize");
    return typeof v === "number" ? v : Number(settings().font_size) || 13;
  }

  // Row height and the code font's advance (a monospace 0.6em) follow the text size. Set at the top of render.
  sizeText() {
    this.lineH = Math.round(this.fontSize * spacing());
    this.charW = this.fontSize * 0.6;
  }

  get numWidth() { return Math.ceil((this.digits ?? 2) * this.charW) + 9; }

  // The widest line, with room for the number columns and markers.
  contentW() { return Math.max(300, (this.longest ?? 0) * this.charW * 1.05 + 110); }

  numCols() { return this.numbers ? this.numbered ?? {} : {}; }

  // The diff's width, less the scrollbar gutter while there is one.
  textW() { return (this.viewW ?? 600) - (this.gutter ?? 0); }

  // Each code row's wrapped lines (null for hunk headers), kept per width until the rows change: a render may
  // lay out both with and without the gutter.
  wrapped() {
    const shown = this.numCols(), nums = (shown.old ? this.numWidth : 0) + (shown.next ? this.numWidth : 0);
    const cols = Math.max(20, Math.floor((this.textW() - 22 - 14 - 12 - nums) / this.charW));
    if (this.wrapMemo?.rows !== this.rows) this.wrapMemo = { rows: this.rows, byCols: {} };
    return (this.wrapMemo.byCols[cols] ??= this.rows.map((r) => (r.kind === "@" ? null : wrapTokens(r.tokens ?? [{ text: r.text }], cols))));
  }

  // Rows and cards laid out with `gutter` px kept clear on the right, and the height they come to.
  diffLayout(gutter) {
    this.gutter = gutter;
    const items = this.diffItems(), shown = items ?? this.rows.map((row, index) => ({ row, index }));
    const wrapped = this.wrap ? this.wrapped() : null, hbar = !wrapped && this.contentW() > this.textW();
    const height = shown.reduce((n, x) => n + (x.row ? this.lineH * (wrapped?.[x.index]?.length ?? 1) : x.height), 0) + (hbar ? GUTTER : 0);
    return { items, shown, wrapped, hbar, height };
  }

  key(e, cx) {
    const k = e.keystroke;
    if (k === "j" || k === "down") this.step(1, cx);
    else if (this.tree && (k === "l" || k === "right")) this.treeKey("right", cx);
    else if (this.tree && (k === "h" || k === "left")) this.treeKey("left", cx);
    else if (this.tree && (k === "space" || k === "enter")) this.treeKey("toggle", cx);
    else if (k === "k" || k === "up") this.step(-1, cx);
    else if (k === "g" || k === "home") this.step(-Infinity, cx);
    else if (k === "shift-g" || k === "end") this.step(Infinity, cx);
    else if (k === "v") this.toggleTree(cx);
    else if (k === "w") this.toggleWrap(cx);
    else if (k === "n") this.toggleNumbers(cx);
    else if (k === "m") this.toggleMarkdown(cx);
    else if (k === "r") this.recover(cx);
    else if (k === "q" || k === "escape") run("layout.hide", { id: "review" });
    else if (k === "s") { const at = ["tab", "space", "pane"].indexOf(this.tabPick().source ?? "tab"); this.setSource(["tab", "space", "pane"][(at + 1) % 3], cx); }
    else if (k === "a") this.toggleFiles(cx);
    else if (k === "i" && this.scope === "files") this.toggleIgnored(cx);
    else if (k === "e") this.openInEditor();
    else { const s = SCOPES.find((s) => s.key === k); if (!s) return; this.setScope(s.id, cx); }
    cx.stop_propagation();
  }

  // Tree connectors: rails for open ancestors, then an elbow (├ or └) into this row.
  connectors(x, t, contentLeft) {
    if (!x.depth) return [];
    const col = (c) => 10 + c * INDENT + 6, line = (c) => div().absolute().bg(level(t, c) + "80"), d = x.depth - 1, here = col(d);
    return [
      ...x.rails.map((on, c) => on && line(c).top(0).bottom(0).left(col(c)).w(1)).filter(Boolean),
      line(d).top(0).h(x.last ? rowH() / 2 : rowH()).left(here).w(1),
      line(d).top(rowH() / 2).h(1).left(here).w(contentLeft - here - 3),
    ];
  }

  // The file list: plain rows while short, a virtual list past PLAIN_FILES rows.
  fileList(empty, t) {
    const items = this.tree ? this.treeOf() : null, count = items ? items.length : this.files.length;
    const row = (k, live) => {
      if (!items) return this.fileRow(this.files[k], k, t, undefined, live);
      const x = items[k];
      return x.dir ? this.dirRow(x, t, live) : this.fileRow(this.files[x.i], x.i, t, x, live);
    };
    this.listVirtual = !empty && count > PLAIN_FILES;
    if (!this.listVirtual) {
      return v_flex().id("review-files").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll)
        .when(Boolean(empty), (e) => e.child(div().p(12).text_color(t.dim).child(empty)))
        .when(!empty, (e) => e.children(Array.from({ length: count }, (_x, k) => row(k, true))));
    }
    const key = (k) => (items ? (items[k].dir ? `d${items[k].path}` : `f${items[k].i}`) : `f${k}`);
    return h_flex().flex_1().min_h(0).w_full()
      .child(v_virtual_list("review-files-v", count, rowH(), key, (range) => Array.from({ length: range.end - range.start }, (_x, j) => row(range.start + j, false)))
        .track_scroll(this.listVScroll).on_item_click((k, cx) => this.listClick(k, cx)).flex_1().h_full())
      .child(div().w(GUTTER).h_full().flex_none().relative()
        .child(Scrollbar.vertical("review-files-v").viewport_from_layout().mode("always").absolute().inset_0()));
  }

  dirRow(d, t, live = true) {
    const open = d.open;
    return h_flex().id(`rvd-${d.path}`).relative().w_full().h(rowH()).flex_none().pl(10 + d.depth * INDENT).pr(10).gap(6).items_center().cursor_pointer()
      .text_color(t.muted).when(live, (e) => e.hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.cursorDir = d.path; this.toggleDir(d.path, cx); cx.notify(); }))
      .when(this.cursorDir === d.path, (e) => e.bg(t.selected).text_color(t.foreground))
      .children(this.connectors(d, t, 10 + d.depth * INDENT))
      .child(folderIcon(open, 15).text_color(d.ignored ? t.dim : level(t, d.depth)))
      .child(div().min_w(0).truncate().when(Boolean(d.ignored), (e) => e.text_color(t.dim)).child(d.name));
  }

  fileRow(f, i, t, item, live = true) {
    const tree = Boolean(item), depth = item?.depth, parts = f.path.split("/"), name = parts.pop(), on = i === this.sel && this.cursorDir == null;
    const tone = f.status === "A" ? t.ansi10 : f.status === "D" || f.status === "U" ? t.ansi9 : t.ansi11;
    return h_flex().id(`rv-${f.path}`).relative().w_full().h(rowH()).flex_none().pl(tree ? 10 + depth * INDENT : 10).pr(10).gap(8).items_center().cursor_pointer()
      .when(on, (e) => e.bg(t.selected)).when(!on && live, (e) => e.hover((s) => s.bg(t.hover)))
      .when(live, (e) => e.on_click((_e, cx) => this.pick(i, cx)))
      .when(tree, (e) => e.children(this.connectors(item, t, 10 + depth * INDENT)))
      .child(h_flex().flex_1().min_w(0).gap(6)
        .child(div().w(7).ml(1).flex_none().text_size(ts(11)).text_color(tone).child(f.fresh ? "?" : f.status))
        .child(h_flex().flex_1().min_w(0)
          .when(!tree, (e) => e.child(div().min_w(0).flex_shrink(100).truncate().text_color(t.dim).child(parts.length ? parts.join("/") + "/" : "")))
          .child(div().min_w(0).truncate().text_color(on ? t.foreground : f.ignored ? t.dim : t.muted).when(Boolean(f.more), (e) => e.italic()).child(name))))
      .when(live && Boolean(this.counts[f.path]), (e) => e.child(h_flex().id(`rvc-${f.path}`).flex_none().h(16).px(4).gap(3).items_center().rounded(4)
        .text_size(ts(11)).text_color(t.accent).hover((s) => s.bg(t.selected))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "review", kind: "popup", at: "pointer", width: 220, height: 78, props: { note: true, key: this.repoKey, file: f.path } });
        })
        .child(svg("mods/review/comment.svg").size(11)).child(String(this.counts[f.path]))))
      .when(this.countW.add > 0, (e) => e.child(this.count(f.add, "+", this.countW.add, t.ansi10)))
      .when(this.countW.del > 0, (e) => e.child(this.count(f.del, "−", this.countW.del, t.ansi9)));
  }

  // Columns as wide as the list's widest count, so every row's counts line up.
  countWidths() {
    if (this.countFiles === this.files) return;
    this.countFiles = this.files;
    const w = (key) => { const most = Math.max(0, ...this.files.map((f) => f[key])); return most ? Math.ceil((String(most).length + 1) * 6.6) + 2 : 0; };
    this.countW = { add: w("add"), del: w("del") };
  }

  count(n, sign, w, color) {
    return div().w(w).flex_none().flex().justify_end().text_size(ts(11)).text_color(color).child(n > 0 ? `${sign}${n}` : "");
  }

  // live: drawn as plain children, so it can take handlers. A virtual list's rows can't (hover styles don't apply
  // either); there the list's on_item_click opens the composer. lines: the row's wrapped token lines, when wrapping.
  diffRow(r, t, index, live, lines) {
    if (r.kind === "@") return div().w_full().h(this.lineH).flex_none().px(10).flex().items_center().truncate().bg(t.raised).text_color(t.ansi6).child(r.text);
    const num = (n) => div().w(this.numWidth ?? 40).h(this.lineH).flex_none().flex().items_center().justify_end().whitespace_nowrap().pr(6).text_color(t.dim).child(n === undefined ? "" : String(n));
    const nums = this.numCols(), code = (tokens) => h_flex().h(this.lineH).whitespace_nowrap().children(tokens.map((tk) => this.token(tk, t)));
    const bg = r.kind === "+" ? t.ansi2 + "1c" : r.kind === "-" ? t.ansi1 + "1c" : null;
    const fg = r.kind === "+" ? t.ansi2 : r.kind === "-" ? t.ansi1 : t.dim;
    const anchor = live && anchorOf(r), hovered = Boolean(anchor) && this.hoverRow === index;
    return h_flex().id(`dr-${index}`).relative().w_full().h(this.lineH * (lines?.length ?? 1)).flex_none().items_start().when(Boolean(bg), (e) => e.bg(bg))
      .when(Boolean(anchor), (e) => e.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => { if (on) this.hoverRow = index; else if (this.hoverRow === index) this.hoverRow = null; cx.notify(); })
        .on_click(() => this.commentOn(index)))
      // The add button's own column, so long line numbers never run under it.
      .child(div().w(22).h(this.lineH).flex_none().flex().items_center().justify_center()
        .when(hovered, (e) => e.text_color(t.accent).child(svg("mods/review/comment-plus.svg").size(14))))
      .when(Boolean(nums.old), (e) => e.child(num(r.old)))
      .when(Boolean(nums.next), (e) => e.child(num(r.next)))
      .child(div().w(14).h(this.lineH).flex_none().flex().items_center().text_color(fg).child(r.kind === " " ? "" : r.kind))
      .child((lines
        ? v_flex().flex_1().min_w(0).children(lines.map(code))
        : r.tokens ? code(r.tokens).flex_1() : div().h(this.lineH).flex_1().flex().items_center().whitespace_nowrap().child(r.text)).text_color(t.foreground));
  }

  // XH: opens the shown file in Neovim, in a split right of the focused pane, at the hovered line, else the first
  // change. The split starts in the repo root, so nvim sees the project.
  openInEditor() {
    if (!this.root || !this.open) return;
    const lineAt = (i) => { for (let j = i; j < this.rows.length; j++) if (this.rows[j]?.next !== undefined) return this.rows[j].next; return null; };
    const first = this.rows.findIndex((r) => r.kind === "+" || r.kind === "-");
    const line = (this.hoverRow != null ? lineAt(this.hoverRow) : null) ?? (first >= 0 ? lineAt(first) : null);
    run("terminal.open", { argv: ["nvim", ...(line ? [`+${line}`] : []), this.open], folder: this.root, place: "right" });
  }

  commentOn(index) {
    const r = this.rows[index], anchor = r && anchorOf(r);
    if (anchor) this.compose({ draft: { file: this.open, ...anchor, code: r.text, context: snippet(this.rows, index) } });
  }

  // A virtual list's click: a code line comments on it, a card edits its comment.
  itemClick(key) {
    if (key.startsWith("c")) this.compose({ id: key.slice(1) });
    else this.commentOn(Number(key.slice(1)));
  }

  token(tk, t) {
    const el = div().flex_none().child(tk.text);
    if (tk.kind === "comment") return el.text_color(t.dim).italic();
    if (tk.kind === "heading") return el.text_color(t.ansi4).font_weight(700);
    const color = { string: t.ansi2, number: t.ansi3, keyword: t.ansi5, key: t.ansi4 }[tk.kind];
    return color ? el.text_color(color) : el;
  }

  // Comments live in shared state per repo, so they survive reloads and every scope sees them.
  get repoKey() { return JSON.stringify([this.on ?? null, this.root]); }

  comments() { return (shared("review.comments") ?? {})[this.repoKey] ?? []; }

  setComments(change, key = this.repoKey) {
    const all = shared("review.comments") ?? {};
    setShared("review.comments", { ...all, [key]: change(all[key] ?? []) });
  }

  // XH: the popup fits its content up to this height. 340 leaves room for the comment box at its 8-row max.
  compose(props) {
    openOverlay({ mod: "review", kind: "popup", at: "pointer", width: 480, height: 340, props: { note: true, key: this.repoKey, ...props } });
  }

  // The current tab's agent; with several, the focused one.
  agent() {
    const tab = activeTab()?.id, here = agents().filter((a) => a.tab === tab);
    return here.find((a) => a.focused) ?? here[0] ?? null;
  }

  async send(cx, list = this.comments()) {
    const agent = this.agent(), key = this.repoKey, repo = this.root?.split("/").pop();
    if (!list.length || this.sending) return;
    if (!agent) { notify({ title: "Review", body: "No agent in this tab to send comments to", level: "warning" }); return; }
    this.sending = true;
    cx.notify();
    const r = await this.hcSend(agent.address, formatReview(repo, list));
    this.sending = false;
    if (r.code === 0) {
      // By id: comments added while it sent stay.
      const sent = new Set(list.map((c) => c.id));
      this.setComments((cs) => cs.filter((c) => !sent.has(c.id)), key);
      notify({ title: "Review", body: `Sent ${plural(list.length, "comment")} to ${agent.title || agent.address}`, level: "success" });
    } else notify({ title: "Review: send failed", body: failure(r), level: "error" });
    cx.notify();
  }

  cardWidth() { return Math.max(240, this.textW() - 10); }

  // live (see diffRow): hovering shows send and delete at the top right.
  card(x, t, live) {
    const c = x.comment, hovered = live && this.hoverCard === c.id;
    const line = (child) => div().h(CARD_LINE).flex().items_center().whitespace_nowrap().child(child);
    const action = (id, icon, color, tip, act) => div().id(`${id}-${c.id}`).size(CARD_ACTION).flex().items_center().justify_center().rounded(4)
      .text_color(color).hover((s) => s.bg(t.selected)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(svg(icon).size(12));
    return div().id(`rc-${c.id}`).w_full().h(x.height).p(5)
      .when(live, (e) => e.on_hover((on, cx) => { if (on) this.hoverCard = c.id; else if (this.hoverCard === c.id) this.hoverCard = null; cx.notify(); }))
      .child(h_flex().id(`rcb-${c.id}`).relative().w(this.cardWidth()).h_full().items_start().gap(CARD_ICON_GAP).p(5).pr(CARD_ACTION * 2 + 5)
        .rounded(5).bg(t.raised).text_size(11.5)
        .when(live, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => this.compose({ id: c.id })))
        .child(div().h(CARD_LINE).flex_none().flex().items_center().text_color(t.accent).child(svg("mods/review/comment.svg").size(CARD_ICON)))
        .child(v_flex().flex_1().min_w(0)
          .when(Boolean(x.stale), (e) => e.child(line(`Line ${c.line}${c.side === "old" ? " (removed)" : ""} is no longer in this diff`).text_color(t.ansi3)))
          .children(x.lines.map(line)))
        .when(hovered, (e) => e.child(h_flex().absolute().top(3).right(3)
          .child(action("rcs", "mods/review/send.svg", t.accent, "Send this comment", (cx) => cx.spawn(async (cx) => this.send(cx, [c]))))
          .child(action("rcx", "mods/review/trash.svg", t.blocked, "Delete comment", () => this.setComments((cs) => cs.filter((k) => k.id !== c.id)))))));
  }

  // Diff rows plus comment cards, each card as tall as its wrapped text.
  diffItems() {
    const mine = this.comments().filter((c) => c.file === this.open);
    if (!mine.length) return null;
    const cols = Math.max(20, Math.floor((this.cardWidth() - 10 - CARD_ICON - CARD_ICON_GAP - CARD_ACTION * 2) / CHAR));
    return layoutDiff(this.rows, mine).map((x) => {
      if (x.row) return x;
      const lines = wrap(x.comment.text, cols);
      return { ...x, lines, height: (lines.length + (x.stale ? 1 : 0)) * CARD_LINE + CARD_PAD };
    });
  }

  render(cx) {
    ui = Number(shared("review.panelSize")) || 0;
    this.watchTurns(cx);
    this.retarget(cx);
    // Another tab: its own scope and file (a different repo is retarget's job).
    const tab = activeTab()?.id;
    if (tab !== this.tabId) { const first = this.tabId === undefined; this.tabId = tab; if (!first) { this.open = null; this.refresh(cx, true); } }
    // A comment popover (file menu, Ctrl+Enter) asks for a send through shared state: ids, or a whole file.
    const req = shared("review.sendRequest");
    if (req && req.at !== this.sendAt && req.key === this.repoKey) {
      this.sendAt = req.at;
      const wanted = (c) => (req.ids ? req.ids.includes(c.id) : c.file === req.file);
      // Not from render: send() notifies, which render refuses.
      if (Date.now() - req.at < 5000) cx.timer.after(0, (cx) => cx.spawn(async (cx) => this.send(cx, this.comments().filter(wanted))));
    }
    const t = theme(), file = this.files[this.sel], comments = this.comments(), agent = comments.length ? this.agent() : null;
    this.counts = {};
    for (const c of comments) this.counts[c.file] = (this.counts[c.file] ?? 0) + 1;
    this.countWidths();
    this.sizeText();
    // A text size or font change reaches the markdown view outside render, which can't update a child.
    if (this.mdSent && (this.mdSent.fontSize !== this.fontSize || this.mdSent.textFont !== pick("review.textFont")
      || this.mdSent.codeFont !== codeFont() || this.mdSent.lineHeight !== spacing())) cx.timer.after(0, (cx) => this.syncMd(cx));
    // A vertical bar takes a gutter, which narrows the text and can rewrap it: lay out again with one when it overflows.
    const bare = this.diffLayout(0), vbar = bare.height > (this.viewH ?? Infinity);
    const { items, shown, wrapped, hbar } = vbar ? this.diffLayout(GUTTER) : bare;
    const add =this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const empty = this.error || (this.loading && !this.files.length ? "Loading…" : !this.files.length ? { branch: "No changes on this branch", unpushed: "Everything is pushed", files: "No files" }[this.scope] ?? "No uncommitted changes" : null);

    const browsing = this.scope === "files";
    const list = v_flex().size_full().min_h(0).text_size(ts(11.5))
      .child(header(t)
        .child(div().id("rv-mode").flex_none().font_semibold().cursor_pointer().hover((s) => s.text_color(t.accent))
          .tooltip(browsing ? "Show changes (a)" : "Show all files (a)").on_click((_e, cx) => this.toggleFiles(cx))
          .child(browsing ? "Files" : "Changes"))
        .when(!browsing, (e) => e.child(div().min_w(0).ml(4).truncate().text_size(ts(10)).text_color(t.dim)
          .child((SCOPES.find((s) => s.id === this.scope)?.label ?? "").toLowerCase())))
        .child(div().flex_1())
        .child(div().id("rv-recover").flex_none().w(22).h(20).flex().items_center().justify_center().rounded(4).cursor_pointer()
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Reload (r)")
          .on_click((_e, cx) => this.recover(cx)).child(nerd("\u{f0450}", 13)))
        .when(browsing, (e) => e.child(this.settingsMenu("rv-files", [
          { items: [{ id: "ignored", label: "Show ignored files", key: "i", on: this.showIgnored, keep: true, act: (cx) => this.toggleIgnored(cx) }] },
        ], t)))
        .when(!browsing, (e) => e.child(this.settingsMenu("rv-changes", [
          { title: "Show", items: SCOPES.map((s) => ({ id: s.id, label: s.label, key: s.key, on: this.scope === s.id, act: (cx) => this.setScope(s.id, cx) })) },
          { items: [{ id: "tree", label: "Tree view", key: "v", on: this.tree, keep: true, act: (cx) => this.toggleTree(cx) }] },
        ], t))))
      .child(this.fileList(empty, t));

    // Status bar: what it follows, where and what on the left, key hints on the right.
    const turnAge = this.scope === "turn" && this.turnAt ? age((Date.now() - this.turnAt) / 1000) : null;
    const source = this.tabPick().source ?? "tab";
    const sourceTab = (so) => div().id(`source-${so.id}`).px(5).h(18).flex().items_center().rounded(4).cursor_pointer()
      .bg(source === so.id ? t.selected : t.background).text_color(source === so.id ? t.foreground : t.dim)
      .hover((x) => x.bg(t.hover)).on_click((_e, cx) => this.setSource(so.id, cx)).child(so.label);
    const status = h_flex().h(24).flex_none().px(10).gap(6).items_center().text_size(ts(11)).text_color(t.dim).border_t(1).border_color(t.border)
      .child(h_flex().flex_none().gap(2).items_center().tooltip("What the review follows for this tab").children(SOURCES.map(sourceTab)))
      .when(Boolean(this.root), (e) => e.child(div().flex_none().text_color(t.foreground).child(this.root.split("/").pop())))
      .child(div().min_w(0).flex_shrink(1).truncate().text_color(t.accent).child(this.branch ?? ""))
      .when((this.scope === "branch" || this.scope === "unpushed") && Boolean(this.baseRef), (e) => e.child(div().flex_none().child("vs")).child(div().min_w(0).flex_shrink(1).truncate().text_color(t.ansi4).child(this.baseRef)))
      .when(turnAge !== null, (e) => e.child(div().flex_none().child(`turn ${turnAge} ago`)))
      .when(add > 0, (e) => e.child(div().flex_none().text_color(t.ansi10).child(`+${add}`)))
      .when(del > 0, (e) => e.child(div().flex_none().text_color(t.ansi9).child(`−${del}`)))
      .child(div().flex_1().min_w(8))
      .child(div().flex_none().text_size(ts(10.5)).child("j/k move · h/l folders · u/b/p/t scope · a files · s source · v tree · w wrap · n numbers · m markdown · e nvim · r refresh · q close · cmd-shift-r send"));

    const isMd = Boolean(file) && langOf(file.path) === "markdown", rendered = isMd && this.markdown;
    const diff = v_flex().size_full().min_w(0).min_h(0)
      .child(header(t)
        .child(div().min_w(0).truncate().font_semibold().child(file?.path ?? ""))
        .when(Boolean(file?.fresh), (e) => e.child(div().flex_none().text_size(ts(10.5)).text_color(t.ansi10).child("untracked")))
        .when(rendered, (e) => e.child(div().flex_none().ml(4).text_size(ts(10)).text_color(t.dim).child("rendered")))
        .child(div().flex_1())
        .when(comments.length > 0, (e) => e.child(h_flex().id("rv-send").flex_none().h(20).px(7).gap(5).items_center().rounded(4).cursor_pointer()
          .bg(t.accent + "26").border_1().border_color(t.accent + "59").text_color(t.accent).font_semibold().when(!agent, (s) => s.opacity(0.6)).hover((s) => s.bg(t.accent + "40"))
          .tooltip(agent ? `Send to ${agent.title || agent.address} (cmd-shift-r)` : "No agent in this tab")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => cx.spawn(async (cx) => this.send(cx)))
          .child(svg("mods/review/send.svg").size(12)).child(this.sending ? "Sending…" : `Send ${comments.length}`)))
        .when(comments.length > 0, (e) => e.child(h_flex().id("rv-clear").flex_none().h(20).px(7).gap(5).items_center().rounded(4).cursor_pointer()
          .bg(t.ansi1 + "26").border_1().border_color(t.ansi1 + "59").text_color(t.ansi1).font_semibold().hover((s) => s.bg(t.ansi1 + "40"))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => openOverlay({ mod: "confirm", kind: "dialog", width: 360, height: 170, props: {
            title: `Delete ${comments.length} comment${comments.length === 1 ? "" : "s"}?`,
            detail: `Every review comment in ${this.root?.split("/").pop()}, across all files.`,
            command: { name: "review.clear" },
          } }))
          .child(svg("mods/review/trash.svg").size(12)).child(`Delete ${comments.length}`)))
        .when(comments.length > 0, (e) => e.child(div().w(1).h(14).mx(3).flex_none().bg(t.border)))
        .when(Boolean(file), (e) => e.child(div().id("rv-edit").flex_none().w(22).h(20).flex().items_center().justify_center().rounded(4).cursor_pointer()
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Open in Neovim (e)")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => this.openInEditor()).child(svg("mods/review/edit.svg").size(13))))
        .child(this.settingsMenu("rv-diff", [{ items: [
          { id: "wrap", label: "Wrap lines", key: "w", on: this.wrap, keep: true, act: (cx) => this.toggleWrap(cx) },
          { id: "numbers", label: "Line numbers", key: "n", on: this.numbers, keep: true, act: (cx) => this.toggleNumbers(cx) },
          ...(isMd ? [{ id: "markdown", label: "Rendered markdown", key: "m", on: this.markdown, keep: true, act: (cx) => this.toggleMarkdown(cx) }] : []),
        ] }, ...this.textMenu()], t)))
      .when(rendered, (e) => e.child(v_flex().id("review-md").flex_1().min_h(0).overflow_y_scrollbar()
        .on_size_change((size, cx) => { this.measure("viewW", "viewH")(size, cx); this.syncMd(cx); })
        .children(this.md.elements())))
      .when(!rendered, (e) => e.child(h_flex().flex_1().min_h(0).font_family(codeFont()).text_size(this.fontSize).on_size_change(this.measure("viewW", "viewH"))
        .child(div().flex_1().min_w(0).h_full().relative()
        // Both axes, though only x overflows: an x-only area turns a vertical wheel into a horizontal scroll.
        .child(div().id("review-diff-x").size_full().overflow_scroll()
          .child(div().w_full().min_w(wrapped ? 0 : this.contentW()).h_full().when(hbar, (e) => e.pb(GUTTER))
            .child(shown.length <= PLAIN_MAX
              ? v_flex().id("review-diff").size_full().overflow_y_scroll()
                .children(shown.map((x) => (x.row ? this.diffRow(x.row, t, x.index, true, wrapped?.[x.index]) : this.card(x, t, true))))
              : v_virtual_list("review-diff", shown.length, items || wrapped ? shown.map((x) => (x.row ? this.lineH * (wrapped?.[x.index]?.length ?? 1) : x.height)) : this.lineH,
                (i) => (shown[i].row ? `r${shown[i].index}` : `c${shown[i].comment.id}`),
                (range) => shown.slice(range.start, range.end).map((x) => (x.row ? this.diffRow(x.row, t, x.index, false, wrapped?.[x.index]) : this.card(x, t))))
                .on_item_click((key) => this.itemClick(key)).size_full())))
        .when(hbar, (e) => e.child(Scrollbar.horizontal("review-diff-x").mode("always").absolute().inset_0())))
        .when(vbar, (e) => e.child(div().w(GUTTER).h_full().flex_none().relative()
          .child(Scrollbar.vertical("review-diff").viewport_from_layout().mode("always").absolute().inset_0())))));

    const square = shared("ui.corners") === "square", highlight = shared("ui.focusBorder") !== false;
    return v_flex().id("review").size_full().min_h(0).rounded(square ? 0 : 4).overflow_hidden().bg(t.background)
      // Drawn here, not by the layout: a layout block's focus border lit up while a terminal pane had focus.
      .border(1.34).border_color(t.border).when(highlight, (e) => e.focus((s) => s.border_color(t.accent)))
      .text_color(t.foreground).text_size(ts(12.5))
      .track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)).on_mouse_down("left", () => this.handle.focus())
      .child(h_resizable("review-split").w_full().flex_1().min_h(0)
        .on_resize((sizes) => localStorage.setItem("listWidth", String(Math.round(sizes[0]))))
        .child(resizable_panel().size(Number(localStorage.getItem("listWidth")) || LIST_W).size_range(180, 900)
          .child(v_resizable("review-left").size_full()
            .on_resize((sizes) => localStorage.setItem("commitsHeight", String(Math.round(sizes[1]))))
            .child(resizable_panel().size_range(80).child(list))
            .child(resizable_panel().size(Number(localStorage.getItem("commitsHeight")) || 200).size_range(60).child(this.commitsPanel(t)))))
        .child(resizable_panel().size_range(240).child(diff)))
      .child(status);
  }
}

// The panel; opened as an overlay with { note: true } one of its comment popovers (note.js), with { fonts: key } a
// picker for one of its font settings (fonts.js).
export default class Review extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.view = cx.new(p.note ? Note : p.fonts ? FontPicker : Panel, p);
  }

  render() { return this.view; }
}
