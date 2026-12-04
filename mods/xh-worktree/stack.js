// XH: the Stack dialog, { space, action: "stack", tick?, name?, teardown? }. One worktree name
// across several repos on one machine (the space's), one ticked repo marked lead, an optional
// brief. Go dry-runs the xh-worktree helper for each ticked repo, then opens one tab that runs
// xh-stack.mjs, which sets up each repo in turn and starts a named, briefed Claude in each.
// A name that matches a running stack shows its members. Go then adds the new repos as helpers
// (the spec's `join`), and the driver tags the untagged members and sends the stack's lead a note.
// A third view tears a stack down: it removes each repo's worktree named for the stack, with the
// Worktree dialog's checks and delete (git.js). { teardown, name } opens straight into it.
// main.js hands init and render here for action "stack". Pure parts live in stack-model.js.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, Scrollbar, ScrollHandle } from "gpui-base";
import { run, props, closeOverlay, spaces, panes, terminals, agents, exec, home, appHome, shared, setShared, readTextFile, window } from "herdr";
import { git, checkouts, spaceOf, place, repoOf, problem, warnings, WAIT, tilde, STATUS, submodules, lostCommits, removeCheckout, devServers } from "./git.js";
import { serversNote } from "./hoist.js";
import { parse, readRefs } from "./rows.js";
import { helperDir, helperNode, parseConfig, CONFIG } from "./paths.js";
import { LOGIN } from "./login.js";
import { FOCUS, newToken, addToken } from "./focus.js";
import { repoRows, memberStatus, memberArgs, tick, setLead, stackKey, stackMembers, onMachine, memberLead, leadless, untagged, withMembers, bareAddress, teardownTargets } from "./stack-model.js";

const SHELL = LOGIN;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// A tick box. `off` is a hollow, dim one that can't be ticked.
const box = (t, on, off) =>
  div()
    .flex_none()
    .size(14)
    .rounded(3)
    .border(1)
    .border_color(on ? t.accent : off ? t.border : t.input)
    .bg(on ? t.accent : off ? t.popover : t.background)
    .flex()
    .items_center()
    .justify_center()
    .text_size(10)
    .text_color(t.accent_foreground)
    .child(on ? "✓" : "");

// The tinted buttons of xh-servers, as in main.js. `color` is null for the plain one, else the
// wash's color (t.ansi1 for red).
const button = (t, id, label, color, act, off = false) =>
  div()
    .id(id)
    .flex_none()
    .h(22)
    .px(8)
    .flex()
    .items_center()
    .rounded(4)
    .text_size(11.5)
    .border(1)
    .when(Boolean(color), (el) => el.bg(color + "26").border_color(color + "59").text_color(color))
    .when(!color, (el) => el.border_color(t.border).text_color(t.muted))
    .when(off, (el) => el.opacity(0.5))
    .when(!off, (el) =>
      el
        .cursor_pointer()
        .hover((s) => (color ? s.bg(color + "40") : s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => act(cx)),
    )
    .child(label);

export class StackState {
  constructor(cx) {
    const p = props() ?? {};
    this.on = spaces().find((s) => s.id === p.space)?.machine ?? null;
    this.sel = { ticked: [], lead: null };
    this.picked = null; // the lead picked among a running stack's members, when none is tagged
    this.facts = {}; // repo name: { ready, error, repo, list, branches, refs, job }
    this.chain = Promise.resolve(); // remote: fact loads run one at a time
    this.rowError = {}; // repo name: the dry run's problem
    this.at = 0;
    this.busy = false;
    this.progress = "";
    this.error = "";
    this.warn = null; // the dry runs' warnings, { key, lines }, until Enter again or a change
    this.scroll = ScrollHandle.new();
    this.down = null; // the teardown view's state while it shows, see openTeardown
    this.downScroll = ScrollHandle.new();
    this.home = this.on ? null : home(); // a remote's home comes with the driver check below
    this.handle = cx.focus_handle();
    this.name = InputState.new({ placeholder: 'worktree name, or "name from <base>"' });
    if (p.name) this.name.set_value(p.name);
    this.name.on("change", (_e, cx) => { this.error = ""; this.warn = null; this.rowError = {}; cx.notify(); });
    this.name.on("submit", (_e, cx) => this.go(cx));
    this.name.on("focus", (_e, cx) => { this.nameFocused = true; cx.notify(); });
    this.name.on("blur", (_e, cx) => { this.nameFocused = false; cx.notify(); });
    this.brief = TextareaState.new({ placeholder: "Brief for the lead (optional)", rows: 3 });
    this.brief.set_auto_grow(3, 6);
    // Enter goes, Shift+Enter breaks the line (the textarea inserts it), as in the review notes.
    this.brief.on("submit", (e, cx) => { if (!e?.shift) this.go(cx); });
    this.brief.on("focus", (_e, cx) => { this.briefFocused = true; cx.notify(); });
    this.brief.on("blur", (_e, cx) => { this.briefFocused = false; cx.notify(); });
    this.nameFocused = true;
    this.handle.focus();
    this.name.focus();
    cx.timer.after(100, () => (this.down ? this.handle.focus() : this.name.focus()));
    // tick: pre-tick the space's own repo, which makes it lead.
    const own = (shared("xh.spaceRepos") ?? {})[p.space]?.repo;
    const row = p.tick && this.baseRows().find((r) => r.repo === own);
    if (row) {
      this.sel = tick(this.sel, row.repo);
      this.load(row, cx);
    }
    if (p.teardown) this.openTeardown(cx);
    // The driver: the mod's own copy here, the installed helper on a remote (paths.js helperDir).
    this.config = {};
    this.ready = (async () => {
      this.config = parseConfig(await readTextFile(`${appHome()}/${CONFIG}`).catch(() => null));
      if (!this.on) return (this.driver = `${helperDir(null, this.home, this.config, appHome())}/xh-stack.mjs`);
      const h = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: this.on }).catch(() => null);
      if (!h || h.code !== 0 || !h.stdout.trim()) return;
      this.home = h.stdout.trim();
      const driver = `${helperDir(this.on, this.home, this.config, appHome())}/xh-stack.mjs`;
      this.stale = (await exec("test", ["-f", driver], { on: this.on }).catch(() => ({ code: 1 }))).code !== 0;
      this.driver = driver;
    })();
  }

  baseRows() {
    return repoRows(spaces(), shared("xh.spaceRepos") ?? {}, shared("xh-tabs.recent") ?? [], this.on);
  }

  // The running stack the typed name points at, on this dialog's machine: its members, its lead,
  // and the rows with a row for each member. No members means a new stack. An untagged stack has
  // no lead until one is picked.
  join(m = parse(this.name.value())) {
    const rows = this.baseRows();
    if (!m) return { rows, members: [], lead: null, joining: false };
    const members = stackMembers(onMachine(terminals(), this.on), m[1], rows.map((r) => r.repo));
    return { rows: withMembers(rows, members), members, lead: memberLead(members, this.picked), joining: members.length > 0 };
  }

  rows() {
    return this.join().rows;
  }

  // What go would launch: the new ticked repos, the lead, and the key a warning confirm covers.
  plan(m) {
    const j = this.join(m);
    const inStack = new Set(j.members.map((x) => x.repo));
    const ticked = this.sel.ticked.filter((r) => !inStack.has(r));
    const lead = j.joining ? (j.lead?.repo ?? null) : this.sel.lead;
    const key = stackKey({ name: m[1], base: m[2] ?? null, ticked, lead, join: j.joining ? [...inStack] : null });
    return { j, ticked, lead, key };
  }

  close() {
    closeOverlay(props().overlay);
  }

  // A repo's facts, the first time it is ticked: its checkouts and every local and origin branch.
  load(row, cx) {
    if (this.facts[row.repo]) return;
    const f = (this.facts[row.repo] = { ready: false });
    const work = async () => {
      try {
        const folder = place(spaces().find((s) => s.id === row.space));
        const repo = folder && (await repoOf(folder, this.on));
        if (!repo) throw new Error("not in a git repository");
        const list = await checkouts(repo, this.on);
        // Same fetch as the Worktree dialog, so a branch only on origin shows as one.
        if ((await git(repo.main, ["remote"], this.on)).out.split("\n").includes("origin")) {
          const args = ["fetch", "--prune", "--quiet", "origin"];
          await (this.on ? exec("git", args, { cwd: repo.main, on: this.on, timeout: 60_000 }) : exec("env", ["GIT_TERMINAL_PROMPT=0", "git", ...args], { cwd: repo.main, timeout: 60_000 })).catch(() => {});
        }
        const refs = await git(repo.main, ["for-each-ref", "--format=%(refname)%09%(committerdate:unix)", "refs/heads", "refs/remotes/origin"], this.on);
        Object.assign(f, { repo, list }, readRefs(refs.out, list));
      } catch (error) { f.error = error?.message ?? String(error); }
      f.ready = true;
    };
    // The core runs at most 16 execs at once: on a remote, one repo at a time.
    f.job = this.on ? (this.chain = this.chain.then(work)) : work();
    cx.spawn(async (cx) => { await f.job; cx.notify(); });
  }

  // Drops a repo's facts and reads them again, so the next Enter sees fresh refs.
  reload(row, cx) {
    if (!row) return;
    delete this.facts[row.repo];
    this.load(row, cx);
  }

  toggle(row, cx) {
    if (this.busy || this.join().members.some((x) => x.repo === row.repo)) return;
    this.sel = tick(this.sel, row.repo);
    this.changed();
    if (this.sel.ticked.includes(row.repo)) this.load(row, cx);
    cx.notify();
  }

  lead(row, cx) {
    if (this.busy) return;
    const { members } = this.join();
    if (members.length) {
      // A running stack: the mark moves among members, and only when none is tagged.
      if (members.some((x) => x.role) || !members.some((x) => x.repo === row.repo)) return;
      this.picked = row.repo;
    } else this.sel = setLead(this.sel, row.repo);
    this.changed();
    cx.notify();
  }

  // A changed selection needs a fresh dry run.
  changed() {
    this.warn = null;
    this.error = "";
    this.rowError = {};
  }

  // What a ticked row will do with the typed name.
  status(repo, m) {
    const f = this.facts[repo];
    if (this.rowError[repo]) return { text: this.rowError[repo], bad: true };
    if (!f?.ready) return { text: "…" };
    if (f.error) return { text: f.error, bad: true };
    if (!m) return { text: "" };
    const st = memberStatus(f.list, f.branches, m[1]);
    if (st.kind === "worktree") return { text: `worktree exists, adopted${spaceOf(st.path, f.list, this.on, spaces(), panes()) ? ", space open" : ""}` };
    if (st.kind === "branch") {
      const ref = f.refs.find((b) => b.branch === m[1]);
      return { text: `branch exists${ref && !ref.local ? " on origin" : ""}, will check out` };
    }
    return { text: `new branch from ${m[2] ?? (f.branches.has("develop") ? "origin/develop" : "the default branch")}` };
  }

  go(cx) {
    if (this.busy) return;
    cx.spawn(async (cx) => {
      this.busy = true;
      this.error = "";
      this.rowError = {};
      cx.notify();
      let result;
      try { result = await this.work(cx); } catch (error) { result = String(error); }
      this.busy = false;
      this.progress = "";
      if (result === "") return this.close();
      if (result !== WAIT) this.error = result;
      cx.notify();
    });
  }

  // Dry-runs every ticked repo, stops once on warnings, then opens the driver's tab.
  // Returns "" when done, WAIT to stay open, or what to show.
  async work(cx) {
    const text = this.name.value();
    const m = parse(text);
    if (!m) return text.trim() ? 'Type a worktree name, or "name from <base>".' : "Type a worktree name.";
    const [, name, base] = m;
    const { j, ticked, lead, key } = this.plan(m);
    const { joining } = j;
    if (joining && leadless(j.members)) return `Stack ${name} has no lead: a run stopped early. Close its agent tabs, then run it again.`;
    if (!ticked.length) return joining ? "Tick a repo to add." : "Tick at least one repo.";
    if (joining && !j.lead) return "Mark the lead first.";
    // XH: the helpers need bash and node, which a local space in the Windows app doesn't have.
    if (!this.on && window()?.platform === "windows") return "Stacks run on a space's machine with bash: open this from a space on your Linux or macOS machine.";
    await this.ready;
    if (!this.driver) return "Could not find the remote home folder.";
    if (this.stale) return `xh-stack.mjs on ${this.on} is out of date. Update herdr-mods there.`;
    const space = this.tabSpace();
    if (!space) return `No space on ${this.on ?? "this computer"} for the stack's tab.`;
    this.progress = "reading repos…";
    cx.notify();
    // A repo whose load failed is read again.
    for (const row of j.rows) if (ticked.includes(row.repo) && this.facts[row.repo]?.error) this.reload(row, cx);
    await Promise.all(ticked.map((r) => this.facts[r]?.job));
    const members = [];
    for (const repo of ticked) {
      const f = this.facts[repo];
      if (!f?.repo) return `${repo}: ${f?.error ?? "not loaded"}`;
      const status = memberStatus(f.list, f.branches, name);
      const into = status.kind === "worktree" ? spaceOf(status.path, f.list, this.on, spaces(), panes()) : null;
      members.push({ repo, lead: !joining && repo === lead, intoSpace: into?.id ?? null, args: memberArgs(f.repo.main, name, base ?? null, status), main: f.repo.main });
    }
    // XH: the helper opens each space through its machine's own core. The lead's carries the
    // token that brings this window to it (focus.js, xh-spaces); helpers open with --no-focus.
    const token = newToken();
    const open = ["--focus-token", token];
    // Warnings stop here once. Enter again on the same name, base, ticks, lead and members goes on.
    if (this.warn?.key !== key) {
      const script = this.driver.replace(/xh-stack\.mjs$/, "xh-worktree");
      const lines = [];
      for (const mb of members) {
        this.progress = `checking ${mb.repo}…`;
        cx.notify();
        const dry = await exec(SHELL[0], [...SHELL.slice(1), script, "--claude", ...open, ...mb.args, "--dry-run"], { cwd: mb.main, on: this.on, timeout: 120_000 });
        if (dry.code !== 0) {
          this.rowError[mb.repo] = /--focus-token/.test(`${dry.stderr}${dry.stdout}`)
            ? `The xh-worktree helper${this.on ? ` on ${this.on}` : ""} is out of date. Update herdr-mods there.`
            : problem(dry);
          this.warn = null;
          this.reload(this.rows().find((r) => r.repo === mb.repo), cx);
          return WAIT;
        }
        lines.push(...warnings(dry).map((l) => `${mb.repo}: ${l}`));
      }
      if (lines.length) {
        this.warn = { key, lines };
        return WAIT;
      }
    }
    this.warn = null;
    // The name may have changed during the dry runs: launch only what they checked.
    const now = parse(this.name.value());
    if (!now || this.plan(now).key !== key) return "The name or the stack changed during the check. Press Enter again.";
    const spec = { stack: name, brief: joining ? "" : this.brief.value().trim(), open, members: members.map(({ main, ...mb }) => mb) };
    // Joining: the new repos are helpers of the running stack's lead, which gets a note. The note
    // goes by hc send only to a live agent: after Claude exits, its tab is a plain shell, which
    // would run the note. Otherwise the driver prints it. Untagged members get tagged.
    if (joining) {
      const live = agents().some((a) => a.address === j.lead.address);
      spec.join = {
        lead: { name: j.lead.session, repo: j.lead.repo, address: live ? bareAddress(j.lead.address) : null },
        members: untagged(j.members, j.lead),
      };
    }
    const tab = joining ? `stack ${name} ${ticked.map((r) => `+${r}`).join(" ")}` : `stack ${name}`;
    setShared(FOCUS, addToken(shared(FOCUS), token));
    run("tab.new", { space, name: tab, argv: [...SHELL, helperNode(this.on, this.config), this.driver, JSON.stringify(spec)] });
    return "";
  }

  // The space for the driver's tab: the dialog's own, else any on the same machine.
  tabSpace() {
    const here = (s) => (s.machine ?? null) === this.on;
    const own = spaces().find((s) => s.id === props().space);
    return own && here(own) ? own.id : spaces().find(here)?.id;
  }

  // The list holds the keyboard: arrows, space and l act on rows.
  focusList(at) {
    if (at !== undefined) this.at = at;
    this.handle.focus();
    this.scroll.scroll_to_item(this.at);
  }

  key(e, cx) {
    if (this.down) return this.downKey(e, cx);
    if (e.key === "escape") return this.close();
    const j = this.join();
    const rows = j.rows;
    const n = rows.length;
    // Text fields keep their keys, and their Enter is submit. Down leaves the name for the list,
    // up leaves an empty brief for it.
    if (this.nameFocused) {
      if (e.key !== "down") return;
      this.focusList(0);
    } else if (this.briefFocused) {
      if (e.key !== "up" || this.brief.value()) return;
      this.focusList(Math.max(0, n - 1));
    } else {
      const at = Math.min(this.at, n - 1);
      const mod = e.modifiers.platform || e.modifiers.control || e.modifiers.alt;
      if (e.key === "enter") this.go(cx);
      else if (e.key === "up") at <= 0 ? this.name.focus() : this.focusList(at - 1);
      // Joining hides the brief: the list ends at the last row.
      else if (e.key === "down") {
        if (at < n - 1) this.focusList(at + 1);
        else if (!j.joining) this.brief.focus();
      }
      else if (e.key === "space" && n) this.toggle(rows[at], cx);
      else if (e.key === "l" && !mod && n) this.lead(rows[at], cx);
      else return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  render(t) {
    if (this.down) return this.renderTeardown(t);
    const m = parse(this.name.value());
    const j = this.join(m);
    const rows = j.rows;
    const { joining } = j;
    // A tagged stack's lead is fixed. In an untagged one the mark moves among members.
    const pickLead = !j.members.some((x) => x.role);
    const noLead = joining && leadless(j.members);
    const at = Math.min(this.at, rows.length - 1);
    const row = (r, i) => {
      const member = j.members.find((x) => x.repo === r.repo);
      const ticked = !member && this.sel.ticked.includes(r.repo);
      const lead = joining ? j.lead?.repo === r.repo : this.sel.lead === r.repo;
      const canLead = joining ? Boolean(member) && pickLead : ticked;
      const st = member
        ? { text: member.role ? `in stack · ${member.role}` : "in stack", member: true }
        : ticked
          ? this.status(r.repo, m)
          : { text: "" };
      return h_flex()
        .id(`st-${i}`)
        .flex_none()
        .min_h(30)
        .px(10)
        .gap(8)
        .items_center()
        .rounded(7)
        .when(i === at, (el) => el.bg(t.selected))
        .when(i !== at, (el) => el.hover((s) => s.bg(t.hover)))
        .child(
          h_flex()
            .id(`st-tick-${i}`)
            .flex_none()
            .w(170)
            .gap(8)
            .items_center()
            .when(!member, (el) => el.cursor_pointer())
            .on_click((_e, cx) => { this.focusList(i); this.toggle(r, cx); })
            // A member's box is a hollow, dim one: it can't be ticked.
            .child(box(t, ticked, Boolean(member)))
            .child(div().flex_1().min_w(0).truncate().text_color(ticked || member ? t.foreground : t.muted).child(r.repo)),
        )
        .child(
          div()
            .id(`st-lead-${i}`)
            .flex_none()
            .w(56)
            .text_size(11.5)
            .when(lead, (el) => el.text_color(t.accent).child("★ lead"))
            .when(canLead && !lead, (el) =>
              el
                .cursor_pointer()
                .text_color(t.dim)
                .hover((s) => s.text_color(t.accent))
                .on_click((_e, cx) => { this.focusList(i); this.lead(r, cx); })
                .child("☆ lead"),
            ),
        )
        .child(
          div()
            .id(`st-status-${i}`)
            .flex_1()
            .min_w(0)
            .py(6)
            .text_size(11.5)
            .text_color(st.bad ? t.blocked : st.member ? t.muted : t.dim)
            .when(!st.bad, (el) => el.truncate())
            .on_click((_e, cx) => { this.focusList(i); cx.notify(); })
            .child(st.text),
        );
    };
    const field = (focused) => (el) => el.rounded(6).border(1).border_color(focused ? t.accent : t.input).bg(t.background).text_color(t.foreground);
    const hint = this.warn
      ? "↵ go anyway · esc close"
      : this.nameFocused
        ? "↓ repos · ↵ go · esc close"
        : this.briefFocused
          ? "⇧↵ new line · ↵ go · esc close"
          : `↑↓ move · space tick${pickLead ? " · l lead" : ""} · ↵ go · esc close`;
    return v_flex()
      .id("stack")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(
        h_flex()
          .child(div().flex_1().font_semibold().text_color(t.foreground).child(joining ? "Add to stack" : "Stack"))
          .child(div().text_size(11).text_color(t.dim).child(this.on ?? "this computer")),
      )
      .child(Input.new(this.name).h(32).px(10).items_center().map(field(this.nameFocused)))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .id("st-list")
              .size_full()
              .overflow_y_scroll()
              .track_scroll(this.scroll)
              .children(rows.map(row))
              .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child(`No repos with a space on ${this.on ?? "this computer"}.`))),
          )
          .child(Scrollbar.vertical("st-list").absolute().inset_0()),
      )
      // Joining: no brief. New repos join as helpers and the lead gets a note.
      .when(joining, (el) =>
        el.child(
          div()
            .flex_none()
            .px(10)
            .text_size(11.5)
            .text_color(noLead ? t.blocked : t.dim)
            .child(
              noLead
                ? "This stack has no lead: a run stopped early."
                : j.lead
                  ? `New repos join as helpers. ${j.lead.session} gets a note.`
                  : "New repos join as helpers. Mark the stack's lead first: click ☆ lead or press l.",
            ),
        ),
      )
      .when(!joining, (el) =>
        el.child(
          div()
            .id("st-brief")
            .flex_none()
            .px(10)
            .py(6)
            .cursor_text()
            .map(field(this.briefFocused))
            .on_click(() => this.brief.focus())
            .child(Textarea.new(this.brief).w_full().text_color(t.foreground)),
        ),
      )
      .when(Boolean(this.warn), (el) => el.child(this.renderWarn(t)))
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .text_size(11)
          .text_color(t.dim)
          .when(this.canTearDown(m, j), (el) => el.child(button(t, "st-teardown", "Tear down…", t.ansi1, (cx) => this.openTeardown(cx), this.busy)))
          .child(div().flex_1())
          .when(this.busy, (el) => el.child(div().frames(SPIN, 90)))
          .child(this.busy ? this.progress || "working…" : hint),
      );
  }

  // --- Teardown ---

  // Whether the Stack view offers "Tear down…": the name has running members, or a ticked
  // repo's checkouts (read for its status) hold a worktree on it.
  canTearDown(m, j) {
    if (!m) return false;
    return j.members.length > 0 || Object.values(this.facts).some((f) => f.ready && f.list && teardownTargets(f.list, m[1]).length > 0);
  }

  // Switches to the teardown view and reads every repo in the list for worktrees on the name.
  openTeardown(cx) {
    const m = parse(this.name.value());
    if (!m || this.busy) return;
    const rows = this.join(m).rows;
    // d.repos[i]: the targets of rows[i], so the view keeps the dialog's repo order.
    const d = (this.down = { name: m[1], repos: rows.map(() => []), failed: [], loading: true, at: 0, branches: false, error: "" });
    this.nameFocused = false;
    this.briefFocused = false;
    this.handle.focus();
    const jobs = rows.map((row, i) => {
      const work = () => this.loadTeardown(d, row, i);
      // The core runs at most 16 execs at once: on a remote, one repo at a time.
      return this.on ? (this.chain = this.chain.then(work)) : work();
    });
    // Rows show as each repo is read. Delete waits for all of them.
    for (const job of jobs) cx.spawn(async (cx) => { await job; cx.notify(); });
    cx.spawn(async (cx) => {
      await Promise.all(jobs);
      d.loading = false;
      cx.notify();
    });
    cx.notify();
  }

  // One repo's targets and their risks, as the Worktree dialog's delete checks them.
  async loadTeardown(d, row, i) {
    try {
      const folder = place(spaces().find((s) => s.id === row.space));
      const repo = folder && (await repoOf(folder, this.on));
      if (!folder) return; // a member's repo with no space here: nothing to read it from
      if (!repo) return void d.failed.push(`${row.repo}: ${folder} is not in a git repository.`);
      const list = await checkouts(repo, this.on);
      // A repo always lists its main checkout: an empty list means the read failed.
      if (!list.length) return void d.failed.push(`${row.repo}: couldn't read its worktrees.`);
      for (const c of teardownTargets(list, d.name)) {
        const r = { repo: row.repo, main: repo.main, path: c.path, list, ticked: false, done: false, gone: false };
        r.st = { ready: false, dirty: false, unpushed: [], branchLost: false, servers: [], deleteBranch: false, error: "" };
        d.repos[i].push(r);
        try {
          const status = await git(c.path, STATUS, this.on);
          if (!status.ok) throw new Error(status.err || "git status failed.");
          r.st.dirty = status.out !== "";
          r.st.unpushed = (await submodules(c.path, this.on)).unpushed;
          r.st.branchLost = await lostCommits(repo.main, d.name, this.on);
          r.st.servers = (await devServers(c.path, this.on)) ?? [];
          r.st.ready = true;
          r.ticked = true;
        } catch (error) { r.st.error = error?.message ?? String(error); }
      }
    } catch (error) { d.failed.push(`${row.repo}: ${error?.message ?? String(error)}`); }
  }

  downRows() {
    return this.down.repos.flat();
  }

  toggleDown(r, cx) {
    if (this.busy || !r.st.ready || r.gone) return;
    r.ticked = !r.ticked;
    this.down.error = "";
    cx.notify();
  }

  toggleBranches(cx) {
    if (this.busy) return;
    this.down.branches = !this.down.branches;
    this.down.error = "";
    cx.notify();
  }

  // Back to the Stack view, as it was.
  backDown(cx) {
    if (this.busy) return;
    this.down = null;
    this.name.focus();
    cx.notify();
  }

  focusDown(at) {
    this.down.at = at;
    this.handle.focus();
    this.downScroll.scroll_to_item(at);
  }

  // Removes each ticked worktree in turn, with removeCheckout's re-check, space close and
  // branch delete. A failure stays on its row and the rest go on. Closes when none are left.
  deleteDown(cx) {
    const d = this.down;
    if (!d || d.loading || this.busy) return;
    const todo = this.downRows().filter((r) => r.ticked && r.st.ready && !r.gone);
    if (!todo.length) {
      d.error = "Tick a worktree to delete.";
      return cx.notify();
    }
    cx.spawn(async (cx) => {
      this.busy = true;
      d.error = "";
      const work = async () => {
        for (const r of todo) {
          this.progress = `removing ${r.repo}…`;
          r.st.error = "";
          r.st.deleteBranch = d.branches;
          cx.notify();
          try {
            const space = spaceOf(r.path, r.list, this.on, spaces(), panes());
            const error = await removeCheckout({ main: r.main, top: r.path, branch: d.branches ? d.name : null, space, on: this.on }, r.st);
            if (!error) r.done = true;
            else {
              r.st.error = error;
              // Only the branch delete failed: the worktree is gone, so the row can't go again.
              if (r.st.removed) {
                r.gone = true;
                r.ticked = false;
              }
            }
          } catch (error) { r.st.error = error?.message ?? String(error); }
        }
      };
      // On a remote, after any repo read still running: git calls never overlap there.
      await (this.on ? (this.chain = this.chain.then(work)) : work());
      d.repos = d.repos.map((list) => list.filter((r) => !r.done));
      // The Stack view's facts for these repos are stale now: read them again when ticked.
      for (const repo of new Set(todo.filter((r) => r.done || r.gone).map((r) => r.repo))) {
        delete this.facts[repo];
        const row = this.rows().find((x) => x.repo === repo);
        if (row && this.sel.ticked.includes(repo)) this.load(row, cx);
      }
      this.busy = false;
      this.progress = "";
      // Every repo of this Delete worked: done, even with unticked rows left.
      if (todo.every((r) => r.done)) return this.close();
      d.at = Math.min(d.at, this.downRows().length - 1);
      cx.notify();
    });
  }

  downKey(e, cx) {
    const d = this.down;
    const rows = this.downRows();
    const n = rows.length;
    const at = Math.min(d.at, n - 1);
    if (e.key === "escape") this.backDown(cx);
    else if (e.key === "enter") this.deleteDown(cx);
    else if (e.key === "up" && n) this.focusDown(Math.max(0, at - 1));
    else if (e.key === "down" && n) this.focusDown(Math.min(n - 1, at + 1));
    else if (e.key === "space" && n) this.toggleDown(rows[at], cx);
    else if (e.key === "b" && !(e.modifiers.platform || e.modifiers.control || e.modifiers.alt)) this.toggleBranches(cx);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  renderTeardown(t) {
    const d = this.down;
    const rows = this.downRows();
    const at = Math.min(d.at, rows.length - 1);
    const where = (path) => (this.home ? tilde(path, this.home) : path);
    const line = (color, text) => div().pl(22).text_size(11.5).text_color(color).child(text);
    const row = (r, i) => {
      const there = spaceOf(r.path, r.list, this.on, spaces(), panes());
      const st = r.st;
      return v_flex()
        .id(`td-${i}`)
        .flex_none()
        .px(10)
        .py(6)
        .gap(3)
        .rounded(7)
        .when(i === at, (el) => el.bg(t.selected))
        .when(i !== at, (el) => el.hover((s) => s.bg(t.hover)))
        .when(st.ready && !r.gone, (el) => el.cursor_pointer())
        .on_click((_e, cx) => { this.focusDown(i); this.toggleDown(r, cx); })
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(box(t, r.ticked, !st.ready || r.gone))
            .child(div().flex_none().w(140).truncate().text_color(r.ticked ? t.foreground : t.muted).child(r.repo))
            .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(`${where(r.path)}${there ? " · space open" : ""}`)),
        )
        .when(!st.ready && !st.error, (el) => el.child(line(t.muted, "Checking…")))
        .when(st.dirty, (el) => el.child(line(t.blocked, "Uncommitted changes will be lost.")))
        .when(st.unpushed.length > 0, (el) => el.child(line(t.blocked, `Submodule ${st.unpushed.join(", ")} has commits pushed nowhere.`)))
        .when(d.branches && st.branchLost, (el) => el.child(line(t.blocked, `Branch ${d.name} has commits on no other branch.`)))
        .when(st.servers.length > 0, (el) => el.child(line(t.muted, serversNote(st.servers))))
        .when(Boolean(st.error), (el) => el.child(line(t.blocked, st.error)));
    };
    const ticked = rows.some((r) => r.ticked && r.st.ready && !r.gone);
    return v_flex()
      .id("stack")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(
        h_flex()
          .child(div().flex_1().font_semibold().text_color(t.foreground).child(`Tear down stack ${d.name}`))
          .child(div().text_size(11).text_color(t.dim).child(this.on ?? "this computer")),
      )
      .child(div().text_color(t.muted).child(`Delete closes each ticked worktree's space, ending its agents, then removes the worktree.${d.branches ? "" : " Branches stay."}`))
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .id("td-list")
              .size_full()
              .overflow_y_scroll()
              .track_scroll(this.downScroll)
              .children(rows.map(row))
              .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child(d.loading ? "Reading repos…" : `No worktrees named ${d.name}.`))),
          )
          .child(Scrollbar.vertical("td-list").absolute().inset_0()),
      )
      .children(d.failed.map((f) => div().px(10).text_size(11.5).text_color(t.blocked).child(f)))
      .child(
        h_flex()
          .id("td-branches")
          .flex_none()
          .px(10)
          .gap(8)
          .items_center()
          .cursor_pointer()
          .on_click((_e, cx) => this.toggleBranches(cx))
          .child(box(t, d.branches, false))
          .child(div().text_color(t.foreground).child("Also delete branches (local)")),
      )
      .when(Boolean(d.error), (el) => el.child(div().text_color(t.blocked).child(d.error)))
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .justify_end()
          .text_size(11)
          .text_color(t.dim)
          .when(this.busy || d.loading, (el) => el.child(div().frames(SPIN, 90)))
          .child(this.busy ? this.progress || "working…" : d.loading ? "reading repos…" : "↑↓ move · space tick · b branches · ↵ delete · esc back")
          .child(div().w(4))
          .child(button(t, "td-back", "Back", null, (cx) => this.backDown(cx), this.busy))
          .child(button(t, "td-delete", "Delete", t.ansi1, (cx) => this.deleteDown(cx), this.busy || d.loading || !ticked)),
      );
  }

  // The dry runs' warnings, in the Worktree dialog's box.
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
      .child(div().text_color(t.dim).child("Enter again to go anyway."));
  }
}
