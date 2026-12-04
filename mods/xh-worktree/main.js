// Worktree dialog: { space, action: "open" | "new" | "remove" } or
// { folder, machine } for a repo without a space; optional { branch, tab, argv }.
// XH clone of the shipped `worktree` mod. "open" and "new" show one picker: the repo's
// checkouts filtered by what you type, plus a row to create that branch; each row can be
// deleted. { branch } still creates at once, and "remove" removes the dialog's own space.
// New worktree runs hoist-ai's setup-worktree script (the xh-worktree helper) on the space's machine:
// a dry run for problems and warnings, then the real run in a visible tab that opens the new
// space when done. { argv }, and a remote without the helper, keep the shipped plain
// `git worktree add`.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, exec, home, appHome, shared, setShared, readTextFile, window } from "herdr";
import { git, checkouts, spaceOf, place, repoOf, problem, warnings, WAIT, tilde, STATUS, submodules, lostCommits, removeCheckout, devServers } from "./git.js";
import { serversNote } from "./hoist.js";
import { parse, readRefs, pickRows } from "./rows.js";
import { StackState } from "./stack.js";
import { helperDir, parseConfig, CONFIG } from "./paths.js";
import { LOGIN } from "./login.js";
import { FOCUS, newToken, addToken } from "./focus.js";

// XH: shared, so the choice holds across spaces (localStorage is per props, so per space).
const CLAUDE = "xh-worktree.claude";
const CLAUDE_ARGV = ["claude"];


// Checkouts go to <ROOT>/<repo>/<branch, slashes as dashes>.
const ROOT = (home) => `${home}/.herdr/worktrees`;
const slug = (branch) => branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
const ago = (s) => {
  const d = Date.now() / 1000 - s;
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))}m` : d < 86400 ? `${Math.round(d / 3600)}h` : d < 86400 * 60 ? `${Math.round(d / 86400)}d` : `${Math.round(d / 86400 / 30)}mo`;
};

export default class Worktree extends View {
  init(_props, cx) {
    // XH: the Stack dialog (stack.js) has its own state and view.
    if (props()?.action === "stack") {
      this.stack = new StackState(cx);
      return;
    }
    this.on = this.space()?.machine;
    this.userHome = this.on ? null : home();
    // XH: one picker for open and new. { branch } creates at once; remove keeps its own view.
    this.picking = props()?.action !== "remove" && !props()?.branch;
    this.text = props()?.branch ?? "";
    this.list = undefined; // picking: the checkouts, once read
    this.branches = new Set(); // picking: local and origin branch names
    this.refs = []; // picking: branches no checkout has, newest first
    this.fetch = null; // picking: "fetching" | "done" | "failed", null when not fetched
    this.fetching = null; // picking: the background fetch, awaited before creating
    this.confirm = null; // picking: the checkout being deleted, with its checks
    this.at = 0;
    this.input = InputState.new({ value: this.text, placeholder: this.picking ? "filter, or a new branch name" : "branch name" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = ""; this.warn = null; this.at = 0; cx.notify(); });
    // Submit carries the modifiers: ⌘↵ flips the Claude choice for this one go.
    this.input.on("submit", (e, cx) => (this.picking ? this.act(this.selected(), e.secondary, cx) : this.go(cx)));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    // XH: whether the xh-worktree helper is on the space's machine (checked for remotes). A local
    // space in the Windows app has no bash, so it keeps the plain `git worktree add`.
    this.scripted = !(!this.on && window()?.platform === "windows");
    this.config = {}; // user/xh-worktree/config.json: remoteDir, node
    this.handle = cx.focus_handle();
    this.handle.focus(); // the root is mounted from the first frame: keep the keyboard here while loading
    if (props()?.action !== "remove") this.input.focus();
    this.busy = false;
    this.error = "";
    this.warn = null; // XH: the dry run's warnings, { key, lines }, until Enter again or typing
    this.repo = undefined; // undefined: looking, null: not in git
    this.dirty = false;
    this.unpushed = [];
    this.branch = null; // remove: the worktree's branch
    this.deleteBranch = false; // remove: also delete that branch
    this.branchLost = false; // remove: deleting it loses commits
    this.servers = []; // remove: its Hoist dev servers that are up, which stop first
    cx.spawn(async (cx) => {
      try {
        this.config = parseConfig(await readTextFile(`${appHome()}/${CONFIG}`).catch(() => null));
        if (this.on) {
          let result;
          try { result = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: this.on }); } catch {}
          if (!result || result.code !== 0 || !result.stdout.trim()) result = await exec("powershell.exe", ["-NoProfile", "-Command", "[Console]::Write($HOME)"], { on: this.on });
          if (result.code !== 0 || !result.stdout.trim()) throw new Error("Could not find the remote home folder.");
          this.userHome = result.stdout.trim().replace(/\\/g, "/");
          // XH: another machine runs its own copy of the helper (see paths.js helperDir).
          this.scripted = (await exec("test", ["-x", this.script()], { on: this.on }).catch(() => ({ code: 1 }))).code === 0;
        }
        this.folder = props()?.folder || place(this.space()) || this.userHome;
        // The repo is set last: Enter does nothing until the warnings it consents to are known.
        const repo = await repoOf(this.folder, this.on);
        if (repo && props().action === "remove") {
          this.dirty = (await git(repo.top, STATUS, this.on)).out !== "";
          this.unpushed = (await submodules(repo.top, this.on)).unpushed;
          const b = await git(repo.top, ["symbolic-ref", "--quiet", "--short", "HEAD"], this.on);
          this.branch = b.ok ? b.out : null; // null: detached, nothing to delete
          if (this.branch) this.branchLost = await lostCommits(repo.main, this.branch, this.on);
          this.servers = (await devServers(repo.top, this.on)) ?? [];
        }
        if (repo && this.picking) await this.load(repo);
        this.repo = repo;
        cx.notify();
        // The list (and with it the filter input) only mounts once loading is
        // done, so the keyboard must move there now: a focus call made while
        // loading lands on nothing and the dialog stays keyboard-dead.
        this.handle.focus();
        if (props().action !== "remove") cx.timer.after(100, () => this.input.focus());
        if (props().branch) await this.work(cx);
        if (repo && this.picking && (await git(repo.main, ["remote"], this.on)).out.split("\n").includes("origin")) this.fetchOrigin(cx);
      } catch (error) { this.repo = null; this.error = String(error); cx.notify(); }
    });
  }

  space() {
    const p = props() ?? {};
    return spaces().find((s) => s.id === p.space) ?? (p.folder ? { folder: p.folder, machine: p.machine ?? null, name: "" } : undefined);
  }

  close() {
    closeOverlay(props().overlay);
  }

  go(cx) {
    if (this.busy || !this.repo) return;
    cx.spawn(async (cx) => this.work(cx));
  }

  async work(cx, task) {
    if (this.busy || !this.repo) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    let result = "";
    try { result = task ? await task() : props().action === "remove" ? await this.remove() : await this.create(); }
    catch (error) { result = String(error); }
    this.error = result === WAIT ? "" : result;
    this.busy = false;
    if (!this.error && result !== WAIT) this.close();
    cx.notify();
  }

  // XH: { branch, base } from the picker's create row, else what was typed.
  async create(item, claude = false) {
    const m = item ? [null, item.branch, item.base] : parse(this.text);
    if (!m) return this.text.trim() ? 'Type a branch name, or "name from <base>".' : "Type a branch name.";
    const [, branch, base] = m;
    if (this.fetching) await this.fetching;
    if (props().argv) return this.createPlain(branch, base, claude);
    // XH: another machine runs its own copy of the xh-worktree helper. The real run's
    // tab goes in a space there. Without either, fall back to the plain add.
    const space = this.tabSpace();
    if (!this.scripted || (this.on && !space)) return this.createPlain(branch, base, claude);
    return this.provision(this.script(), space, branch, base, claude);
  }

  // XH: the xh-worktree helper on the space's machine.
  script() {
    return `${helperDir(this.on, this.userHome, this.config, appHome())}/xh-worktree`;
  }

  // XH: the space for the real run's tab: the dialog's own, else any on the same machine.
  tabSpace() {
    const on = (s) => (s.machine ?? null) === (this.on ?? null);
    const own = spaces().find((s) => s.id === props().space);
    return own && on(own) ? own.id : spaces().find(on)?.id;
  }

  // hoist-ai's provision script, on the space's machine.
  async provision(script, space, branch, base, claude) {
    const has = async (ref) => (await git(this.repo.main, ["show-ref", "--verify", "--quiet", ref], this.on)).ok;
    const existing = !base && ((await has(`refs/heads/${branch}`)) || (await has(`refs/remotes/origin/${branch}`)));
    // XH: the helper opens the space through its own machine's core, so no window has to be
    // reachable from there. The token brings this window to it (focus.js, xh-spaces).
    const token = newToken();
    const open = ["--focus-token", token];
    const args = ["--repo", this.repo.main, "--branch", branch, ...(base ? ["--base", base] : []), ...(existing ? ["--existing-branch"] : [])];
    // A login shell, so nvm's pnpm and node are on PATH (as for xh-server).
    const shell = [...LOGIN, script];
    // XH: warnings stop here once. Enter again on the same branch, base and Claude choice goes
    // on without a second dry run: the real run's tab stays open if it warns.
    const key = JSON.stringify([branch, base ?? null, claude]);
    if (this.warn?.key !== key) {
      // --claude: xh-worktree also warns when Claude there would lack the xh plugin.
      const dry = await exec(shell[0], [...shell.slice(1), ...(claude ? ["--claude"] : []), ...open, ...args, "--dry-run"], { cwd: this.repo.main, on: this.on, timeout: 120_000 });
      // XH: a helper out of step with this one has no --focus-token.
      if (dry.code !== 0 && /--focus-token/.test(`${dry.stderr}${dry.stdout}`)) return `The xh-worktree helper${this.on ? ` on ${this.on}` : ""} is out of date. Update herdr-mods there.`;
      if (dry.code !== 0) return problem(dry);
      const lines = warnings(dry);
      if (lines.length) {
        this.warn = { key, lines };
        return WAIT;
      }
    }
    this.warn = null;
    setShared(FOCUS, addToken(shared(FOCUS), token));
    run("tab.new", { space, name: `worktree ${branch}`, argv: [...shell, "--open", ...(claude ? ["--claude"] : []), ...open, ...args] });
    return "";
  }

  async createPlain(branch, base, claude) {
    const path = `${ROOT(this.userHome)}/${this.repo.name}/${slug(branch)}`;
    const exists = (await git(this.repo.main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], this.on)).ok;
    const add = exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, base ?? "HEAD"];
    const r = await git(this.repo.top, add, this.on, 600_000);
    if (!r.ok) return r.err || "git worktree add failed.";
    const p = props();
    // Leave spaces unnamed so they follow the checkout folder and nest under the repo.
    run("space.new", { folder: path, machine: this.on ?? "", tab: p.tab, argv: p.argv ?? (claude ? CLAUDE_ARGV : undefined) });
    return "";
  }

  // XH: whether to start Claude in the worktree. Remembered; on until turned off.
  claude() {
    return shared(CLAUDE) ?? true;
  }

  // XH: the picker's rows (rows.js).
  items() {
    return pickRows(this.text, this.list ?? [], this.refs, this.branches);
  }

  selected() {
    const rows = this.items();
    return rows[Math.min(this.at, rows.length - 1)];
  }

  // XH: Enter or a click on a row. `flip` (⌘) does the opposite of the Claude checkbox.
  act(item, flip, cx) {
    if (!item || this.busy || !this.repo) return;
    const claude = this.claude() !== Boolean(flip);
    if (item.create) cx.spawn(async (cx) => this.work(cx, () => this.create(item, claude)));
    else this.open(item, claude);
  }

  // A checkout already shown in a space is gone to as it is: no second Claude there.
  open(c, claude) {
    this.close();
    const s = spaceOf(c.path, this.list, this.on, spaces(), panes());
    if (s) run("space.select", { id: s.id });
    else run("space.new", { folder: c.path, machine: this.on ?? "", ...(claude ? { argv: CLAUDE_ARGV } : {}) });
  }

  // The checkouts, every local and origin branch name, and the branches no checkout has.
  async load(repo = this.repo) {
    const list = await checkouts(repo, this.on);
    const refs = await git(repo.main, ["for-each-ref", "--format=%(refname)%09%(committerdate:unix)", "refs/heads", "refs/remotes/origin"], this.on);
    Object.assign(this, readRefs(refs.out, list));
    this.list = list;
  }

  // XH: fetch origin in the background so new remote branches show, then reload them.
  // Creating waits for it, so the setup script's own git calls don't race it for ref locks.
  fetchOrigin(cx) {
    const args = ["fetch", "--prune", "--quiet", "origin"];
    // Local: never stop for a credential prompt nobody can see.
    const job = this.on ? exec("git", args, { cwd: this.repo.main, on: this.on, timeout: 60_000 }) : exec("env", ["GIT_TERMINAL_PROMPT=0", "git", ...args], { cwd: this.repo.main, timeout: 60_000 });
    this.fetch = "fetching";
    this.fetching = job
      .then((r) => r.code === 0)
      .catch(() => false)
      .then(async (ok) => {
        this.fetch = ok ? "done" : "failed";
        if (ok) await this.load().catch(() => {});
      });
    cx.spawn(async (cx) => {
      await this.fetching;
      cx.notify();
    });
  }

  // XH: a row's delete button. Shows a confirm under the row once the risks are known.
  askDelete(c, cx) {
    if (this.busy) return;
    const st = { path: c.path, branch: c.branch, ready: false, dirty: false, unpushed: [], branchLost: false, servers: [], deleteBranch: false, error: "" };
    this.confirm = st;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const status = await git(c.path, STATUS, this.on);
        if (!status.ok) throw new Error(status.err || "git status failed.");
        st.dirty = status.out !== "";
        st.unpushed = (await submodules(c.path, this.on)).unpushed;
        if (c.branch) st.branchLost = await lostCommits(this.repo.main, c.branch, this.on);
        st.servers = (await devServers(c.path, this.on)) ?? [];
        st.ready = true;
      } catch (error) { st.error = String(error); }
      cx.notify();
    });
  }

  doDelete(cx) {
    const st = this.confirm;
    if (!st?.ready || this.busy) return;
    cx.spawn(async (cx) => {
      this.busy = true;
      st.error = "";
      cx.notify();
      try {
        const space = spaceOf(st.path, this.list, this.on, spaces(), panes());
        st.error = await removeCheckout({ main: this.repo.main, top: st.path, branch: st.branch, space, on: this.on }, st);
        if (!st.error) {
          this.confirm = null;
          await this.load();
        }
      } catch (error) { st.error = String(error); }
      this.busy = false;
      cx.notify();
      this.input.focus();
    });
  }

  async remove() {
    return removeCheckout({ main: this.repo.main, top: this.repo.top, branch: this.branch, space: this.space(), on: this.on }, this);
  }

  key(e, cx) {
    if (e.key === "escape") {
      if (this.confirm && !this.busy) {
        this.confirm = null;
        cx.stop_propagation();
        return cx.notify();
      }
      return this.close();
    }
    if (this.picking) {
      const rows = this.items();
      const n = rows.length;
      // With the input focused, its submit event handles Enter.
      if (e.key === "enter" && !this.inputFocused) this.act(this.selected(), e.modifiers.platform, cx);
      else if ((e.key === "down" || e.key === "up") && n) {
        this.at = (Math.min(this.at, n - 1) + (e.key === "down" ? 1 : n - 1)) % n;
        this.warn = null;
      }
      else return;
      cx.stop_propagation();
      return cx.notify();
    }
    if (props()?.action !== "remove") return;
    if (e.key === "enter") return this.go(cx);
    if (e.key === "space" && this.branch && !this.busy) {
      this.deleteBranch = !this.deleteBranch;
      this.error = "";
      cx.stop_propagation();
      cx.notify();
    }
  }

  // XH: the picker. Rows open a checkout (or go to its space); the last row creates the
  // typed branch; the trash button deletes a checkout after a confirm under its row.
  renderPick(t) {
    const r = this.repo;
    const rows = this.items();
    const all = this.list ?? [];
    const spaceList = spaces();
    const paneList = panes();
    const at = Math.min(this.at, rows.length - 1);
    const local = !this.on && !props()?.argv;
    const tag = (text, color) => div().flex_none().text_size(11).text_color(color).child(text);
    const row = (c, i) => {
      const on = i === at;
      const frame = (el) =>
        el
          .id(`wt-${i}`)
          .flex_none()
          .h(44)
          .pl(10)
          .pr(4)
          .gap(6)
          .items_center()
          .rounded(7)
          .when(on, (el) => el.bg(t.selected))
          .when(!on, (el) => el.hover((s) => s.bg(t.hover)));
      // A branch without a checkout: one muted line; Enter makes its worktree.
      if (c.ref) {
        return frame(h_flex())
          .h(30)
          .cursor_pointer()
          .on_click((e, cx) => this.act(c, e.modifiers.platform, cx))
          .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(c.branch))
          .when(!c.local, (el) => el.child(tag("origin", t.dim)))
          .when(c.at > 0, (el) => el.child(tag(ago(c.at), t.dim)))
          .child(div().flex_none().w(26));
      }
      if (c.create) {
        const detail = c.existing
          ? `existing branch${local ? ", set up by hoist-ai" : ""}`
          : `new branch from ${c.base ?? (local ? "origin/develop" : "here")}${local ? ", set up by hoist-ai" : ""}`;
        return frame(h_flex())
          .cursor_pointer()
          .on_click((e, cx) => this.act(c, e.modifiers.platform, cx))
          .child(div().flex_none().w(14).text_color(t.accent).child("+"))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(div().truncate().text_color(t.foreground).child(`New worktree ${c.branch}`))
              .child(div().truncate().text_size(11.5).text_color(t.dim).child(detail)),
          );
      }
      const there = spaceOf(c.path, all, this.on, spaceList, paneList);
      const confirming = this.confirm?.path === c.path;
      return v_flex()
        .flex_none()
        .child(
          frame(h_flex())
            .child(
              v_flex()
                .id(`wt-open-${i}`)
                .flex_1()
                .min_w(0)
                .h_full()
                .justify_center()
                .cursor_pointer()
                .on_click((e, cx) => this.act(c, e.modifiers.platform, cx))
                .child(
                  h_flex()
                    .gap(8)
                    .items_center()
                    .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.branch ?? "detached"))
                    .when(c.main, (el) => el.child(tag("main checkout", t.dim)))
                    .when(Boolean(there), (el) => el.child(tag("open", t.accent)))
                    .when(!there && c.at > 0, (el) => el.child(tag(ago(c.at), t.dim))),
                )
                .child(div().truncate().text_size(11.5).text_color(t.dim).child(tilde(c.path, this.userHome ?? ""))),
            )
            // The main checkout is the repo itself: no delete.
            .child(
              div()
                .id(`wt-del-${i}`)
                .flex_none()
                .size(26)
                .rounded(4)
                .flex()
                .items_center()
                .justify_center()
                .when(c.main, (el) => el.opacity(0))
                .when(!c.main, (el) =>
                  el
                    .cursor_pointer()
                    .text_color(confirming ? t.ansi1 : t.dim)
                    .hover((s) => s.bg(t.ansi1 + "26").text_color(t.ansi1))
                    .on_click((_e, cx) => this.askDelete(c, cx)),
                )
                .child(svg("mods/xh-worktree/trash.svg").size(14)),
            ),
        )
        .when(confirming, (el) => el.child(this.renderConfirm(t, there)));
    };
    const count = rows.filter((c) => !c.create).length;
    const counts = (count === all.length ? `${all.length} checkouts` : `${count}/${all.length} checkouts`) + (this.fetch === "fetching" ? " \u00b7 fetching\u2026" : this.fetch === "failed" ? " \u00b7 fetch failed" : "");
    // Rows with a header over the branches, and how many more typing would find.
    const typed = Boolean(this.text.trim());
    const more = typed ? 0 : this.refs.length - rows.filter((c) => c.ref).length;
    const lastRef = rows.findLastIndex((c) => c.ref);
    const header = div().flex_none().px(10).pt(10).pb(4).text_size(10.5).text_color(t.dim).child("Branches without a worktree");
    const els = rows.flatMap((c, i) => [
      ...(c.ref && !rows[i - 1]?.ref ? [header] : []),
      row(c, i),
      ...(i === lastRef && more > 0 ? [h_flex().flex_none().h(26).px(10).justify_end().text_size(11).text_color(t.dim).child(`${more} more, type to filter`)] : []),
    ]);
    const claude = this.claude();
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child(`Worktrees${r ? ` of ${r.name}` : ""}`)).child(div().text_size(11).text_color(t.dim).child(r && this.list ? counts : "")))
      .when(r === undefined || (r && this.list === undefined), (el) => el.child(div().text_color(t.muted).child("…")))
      .when(r === null, (el) => el.child(div().text_color(t.muted).child(`${this.folder ? tilde(this.folder, this.userHome ?? "") : "This folder"} is not in a git repository.`)))
      .when(Boolean(r && this.list), (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
          .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
          .when(Boolean(this.warn), (el) => el.child(this.renderWarn(t)))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("wt-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(els)
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("No worktrees. Type a branch name to create one."))),
              )
              .child(Scrollbar.vertical("wt-list").absolute().inset_0()),
          ),
      )
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .text_size(11)
          .text_color(t.dim)
          .child(
            this.checkbox("wt-claude", claude, "Start Claude", t, () => {
              setShared(CLAUDE, !claude);
              this.input.focus();
            }),
          )
          .child(div().flex_1())
          .when(this.busy, (el) => el.child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
          .child(this.busy ? "working…" : this.warn ? "↵ create anyway · esc close" : `↑↓ choose · ↵ open · ⌘↵ ${claude ? "without" : "with"} Claude · esc close`),
      );
  }

  // XH: the dry run's warnings, shown before the real run starts.
  renderWarn(t) {
    return v_flex()
      .flex_none()
      .p(10)
      .gap(6)
      .rounded(6)
      .border(1)
      .border_color(t.blocked + "59")
      .bg(t.blocked + "14")
      .text_size(12)
      .children(this.warn.lines.map((l) => div().text_color(t.foreground).child(l)))
      .child(div().text_color(t.dim).child("Enter again to create it anyway."));
  }

  // XH: the delete confirm under a row, with what would be lost.
  renderConfirm(t, there) {
    const st = this.confirm;
    const warn = (text) => div().text_color(t.blocked).child(text);
    return v_flex()
      .flex_none()
      .mx(10)
      .mt(2)
      .mb(6)
      .p(10)
      .gap(8)
      .rounded(6)
      .border(1)
      .border_color(t.ansi1 + "59")
      .bg(t.ansi1 + "14")
      .child(div().text_color(t.foreground).child(`Delete ${tilde(st.path, this.userHome ?? "")}?${there ? " Its space closes too." : ""}${st.branch && !st.deleteBranch ? " The branch stays." : ""}`))
      .when(!st.ready && !st.error, (el) => el.child(div().text_color(t.muted).child("Checking…")))
      .when(st.dirty, (el) => el.child(warn("It has uncommitted changes: they will be lost.")))
      .when(st.unpushed.length > 0, (el) => el.child(warn(`Submodule ${st.unpushed.join(", ")} has commits that aren't pushed anywhere: they will be lost.`)))
      .when(st.servers.length > 0, (el) => el.child(div().text_color(t.muted).child(serversNote(st.servers))))
      .when(st.ready && Boolean(st.branch), (el) =>
        el.child(
          this.checkbox("wt-del-branch", st.deleteBranch, `Also delete branch ${st.branch}`, t, () => {
            st.deleteBranch = !st.deleteBranch;
            st.error = "";
          }),
        ),
      )
      .when(st.deleteBranch && st.branchLost, (el) => el.child(warn(`Branch ${st.branch} has commits on no other branch or remote: they will be lost.`)))
      .when(Boolean(st.error), (el) => el.child(warn(st.error)))
      .child(
        h_flex()
          .justify_end()
          .gap(6)
          .child(this.button("wt-del-cancel", "Cancel", false, t, (cx) => { this.confirm = null; cx.notify(); this.input.focus(); }))
          .child(this.button("wt-del-go", "Delete", t.ansi1, t, (cx) => this.doDelete(cx), !st.ready)),
      );
  }

  // XH: a checkbox row. `toggle` changes the state; this redraws.
  checkbox(id, on, label, t, toggle) {
    return h_flex()
      .id(id)
      .gap(8)
      .items_center()
      .cursor_pointer()
      .on_click((_e, cx) => { if (this.busy) return; toggle(); cx.notify(); })
      .child(
        div()
          .flex_none()
          .size(14)
          .rounded(3)
          .border(1)
          .border_color(on ? t.accent : t.input)
          .bg(on ? t.accent : t.background)
          .flex()
          .items_center()
          .justify_center()
          .text_size(10)
          .text_color(t.accent_foreground)
          .child(on ? "✓" : ""),
      )
      .child(div().text_color(t.foreground).child(label));
  }

  render(cx) {
    const t = theme();
    if (this.stack) return this.stack.render(t);
    if (this.picking) return this.renderPick(t);
    const remove = props()?.action === "remove";
    const s = this.space();
    const r = this.repo;
    const title = remove ? `Remove worktree ${s?.name ?? ""}?` : `New worktree${r ? ` of ${r.name}` : ""}`;
    const detail =
      r === undefined
        ? "…"
        : r === null
          ? `${this.folder ? tilde(this.folder, this.userHome) : "This folder"} is not in a git repository.`
          : remove
            ? !r.linked
              ? "This is the repository's main checkout, not a worktree."
              : `Closes the space and deletes ${tilde(r.top, this.userHome)}.${this.deleteBranch ? "" : " The branch stays."}`
            : !this.scripted || props()?.argv
              ? `A new space on a checkout in ${tilde(ROOT(this.userHome), this.userHome)}/${r.name}/. A branch that exists is checked out; a new one starts from here.`
              : `A ready-to-run checkout in ${tilde(r.main.replace(/\/[^/]+$/, ""), this.userHome)}/${r.name}-worktrees/, set up by hoist-ai. A branch that exists is checked out. A new one starts from origin/develop, or type "name from <base>".`;
    const blocked = !r || (remove && !r.linked);
    return v_flex()
      .id("worktree")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(title))
      .child(div().text_color(t.muted).child(detail))
      .when(remove && this.dirty, (el) => el.child(div().text_color(t.blocked).child("It has uncommitted changes: they will be lost.")))
      .when(remove && this.unpushed.length > 0, (el) => el.child(div().text_color(t.blocked).child(`Submodule ${this.unpushed.join(", ")} has commits that aren't pushed anywhere: they will be lost.`)))
      .when(remove && this.servers.length > 0, (el) => el.child(div().text_color(t.muted).child(serversNote(this.servers))))
      .when(remove && !blocked && Boolean(this.branch), (el) =>
        el.child(
          this.checkbox("delete-branch", this.deleteBranch, `Also delete branch ${this.branch}`, t, () => {
            this.deleteBranch = !this.deleteBranch;
            this.error = "";
          }),
        ),
      )
      .when(remove && this.deleteBranch && this.branchLost, (el) => el.child(div().text_color(t.blocked).child(`Branch ${this.branch} has commits on no other branch or remote: they will be lost.`)))
      .when(!remove && !blocked, (el) =>
        el.child(
          Input.new(this.input)
            .h(32)
            .px(10)
            .items_center()
            .rounded(6)
            .border(1)
            .border_color(this.inputFocused ? t.accent : t.input)
            .bg(t.background)
            .text_color(t.foreground),
        ),
      )
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .when(!remove && Boolean(this.warn), (el) => el.child(this.renderWarn(t)))
      .child(div().flex_1())
      .child(
        h_flex()
          .justify_end()
          .text_size(11)
          .text_color(t.dim)
          .gap(6)
          .when(this.busy, (el) => el.child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
          .items_center()
          .child(this.busy ? "working…" : blocked ? "esc close" : remove ? `${this.branch ? "space branch · " : ""}↵ remove · esc cancel` : this.warn ? "↵ create anyway · esc cancel" : "↵ create · esc cancel")
          // XH: buttons too, since the branch checkbox puts a hand on the mouse.
          .when(remove && !blocked, (el) =>
            el
              .child(div().w(4))
              .child(this.button("wt-cancel", "Cancel", false, t, () => this.close()))
              .child(this.button("wt-remove", "Remove", true, t, (cx) => this.go(cx))),
          ),
      );
  }

  // XH: the tinted buttons of xh-servers. `primary` is true for the accent wash, or a
  // color for the same wash in that color (red Delete).
  button(id, label, primary, t, act, disabled = false) {
    const off = this.busy || disabled;
    const c = typeof primary === "string" ? primary : t.accent;
    return div()
      .id(id)
      .h(22)
      .px(8)
      .flex()
      .items_center()
      .rounded(4)
      .text_size(11.5)
      .border(1)
      .when(Boolean(primary), (el) => el.bg(c + "26").border_color(c + "59").text_color(c))
      .when(!primary, (el) => el.border_color(t.border).text_color(t.muted))
      .when(off, (el) => el.opacity(0.5))
      .when(!off, (el) =>
        el
          .cursor_pointer()
          .hover((s) => (primary ? s.bg(c + "40") : s.bg(t.hover).text_color(t.foreground)))
          .on_click((_e, cx) => act(cx)),
      )
      .child(label);
  }
}
