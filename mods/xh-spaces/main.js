// Workspace spaces: stable colored avatars (or a Lucide / Font Awesome icon set with Icon… in the
// space menu, kept by space name in user/xh-spaces/space-icons.json), worktrees under their checkout,
// grouped by machine when more than one is known, then by Group… (user/xh-spaces/space-groups.json). Groups and a
// repo's worktrees fold. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, terminals, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, appHome, readTextFile, writeTextFile, notify, pickFolder, nextCommand, checking } from "herdr";
import * as fs from "fs/promises";
import { parseGroups, byGroup, visible, keyOf } from "./groups.js";
import { syncedPath, saveText } from "./paths.js";
import { FOCUS, focusMatches, withoutTokens } from "./focus.js";
import { iconPath, isLucide } from "./icon-path.js";
import { ensureIcons, dropOldIcons, DONE } from "./icon-cache.js";

// XH: whether xh-worktree is installed (true, false; undefined until checked). xh-menu and
// xh-new-menu read it to hide worktree items, since they open that mod by name.
const WORKTREE_MOD = "xh-spaces.worktreeMod";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// XH: a core runs at most 16 execs at once and refuses the rest ("16 execs are running already"). Each check runs
// two at a time, so another machine gets this many checks at once. A refused check is asked again after UNSURE_RETRY.
const REMOTE_CHECKS = 4;
const UNSURE_RETRY = 10000;

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
// Space icons by space name, shared so the picker's change shows at once.
// Personal files: user/xh-spaces/, never the mod folder. Missing files read as empty.
const ICONS = syncedPath("xh.spaceIcons");
// XH: space groups by repo name (see groups.js), set by xh-group-picker.
const GROUPS = syncedPath("xh.spaceGroups");
const NO_GROUPS = { groups: [], repos: {} };
const groupsFile = () => shared("xh.spaceGroups") ?? NO_GROUPS;
const parseIcons = (text) => {
  const v = JSON.parse(text);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
  return v;
};
// Something in a fold needs you: show its mark on what stays visible.
const loud = (status) => status === "blocked" || status === "done";
// A value is "lucide:<name>" (outline) or a bare Font Awesome Solid name.
const spaceIcon = (name) => {
  const v = (shared("xh.spaceIcons") ?? {})[name];
  const path = iconPath(shared("xh.iconDir"), v);
  return path && { path, size: isLucide(v) ? 16 : 15 };
};

// XH: the cyan xh-pane gives a remote pane's header, so another machine's spaces read as "away" here too.
const REMOTE = "#1ec8e8";
// Full row height: rows sit flush, so the bars join into one line down the group.
const remoteBar = () => div().absolute().left(1).top(0).bottom(0).w(2).bg(REMOTE);
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    this.checkWorktreeMod(cx);
    cx.timer.every(60000, (cx) => this.checkWorktreeMod(cx));
    // XH: cmd-n (keys.json "xh-spaces.new") and the palette entries in mod.json land here.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "new") this.newSpace(undefined, cx);
        else if (c === "worktree" || c === "stack") this.openWorktree(c);
      }
    });
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Set(); // local repos' git folders
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.machines = [];
    this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
    for (const state of Object.values(this.reconnecting)) state.busy = false;
    this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]"));
    // XH: folded groups and repos in this window: "g:<machine>:<group>", "r:<machine>:<repo>" (machine "local" here).
    try { this.folds = new Set(JSON.parse(localStorage.getItem("spaces.folds") ?? "[]")); } catch { this.folds = new Set(); }
    this.synced = {};
    this.loadSynced("xh.spaceIcons", ICONS, parseIcons, cx);
    this.loadSynced("xh.spaceGroups", GROUPS, parseGroups, cx);
    this.unpackIcons(cx);
    // A deploy can land new bundles without reloading this mod, or reload it before they arrive.
    cx.timer.every(30000, (cx) => this.unpackIcons(cx));
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  // XH: unpack xh-icon-picker's icon bundles into user/xh-icon-picker/<hash>/ (icon-cache.js), then share that folder
  // as `xh.iconDir`. This copy lives on, unlike the picker. Skipped under `herdr-app check`, which hpull runs on every
  // deploy. A copy that starts unpacking later takes over (`xh.iconUnpack`), so a reload or second window doesn't race.
  // Runs at start and every 30s: the quick path reads only icons.json and the done-marker.
  unpackIcons(cx) {
    if (checking() || this.unpacking) return;
    this.unpacking = true;
    const home = appHome();
    const token = `${Date.now()}-${Math.random()}`;
    let mine = false;
    const claimed = () => {
      if (!mine) { setShared("xh.iconUnpack", token); mine = true; }
      return shared("xh.iconUnpack") === token;
    };
    cx.spawn(async (cx) => {
      // A saved folder that is gone (user/ cleared) would draw blank icons: show letters until the unpack is done.
      const was = shared("xh.iconDir");
      if (was && !(await fs.exists(`${home}/${was}/${DONE}`).catch(() => false))) setShared("xh.iconDir", null);
      const io = { readTextFile, writeFile: fs.writeFile, mkdir: fs.mkdir, exists: fs.exists };
      let dir = null;
      try { dir = await ensureIcons(io, home, claimed); } catch (e) { console.log(`xh-spaces: icons not unpacked yet: ${e}`); }
      if (mine && shared("xh.iconUnpack") === token) setShared("xh.iconUnpack", null);
      this.unpacking = false;
      if (!dir) return;
      if (shared("xh.iconDir") !== dir) setShared("xh.iconDir", dir);
      if (this.iconDir === dir) return;
      this.iconDir = dir;
      // Later, so nothing still drawing an old version's path loses its file mid-frame.
      cx.timer.after(60000, (cx) => cx.spawn(async () => {
        await dropOldIcons({ readdir: fs.readdir, unlink: fs.unlink, rmdir: fs.rmdir }, home, dir);
      }));
    });
  }

  // XH: a new space on this computer asks for its folder first. Without one, Herdr starts it in the focused terminal's
  // folder and records that as the space's folder for good. The picker only browses this computer, so another machine gets
  // a typed path (xh-space-folder). `machine` undefined: the focused space's machine, as Herdr does for clicks.
  // XH: the palette's Worktree… and Stack…, for the shown space, as the + menu opens them.
  openWorktree(action) {
    const space = spaces().find(s => s.active);
    if (!space) return;
    if (shared(WORKTREE_MOD) === false) return notify({ title: "xh-worktree isn't installed", body: "Install the xh-worktree mod to make worktrees and stacks.", level: "warning" });
    if (action === "stack") openOverlay({ mod: "xh-worktree", kind: "dialog", modal: true, width: 560, height: 580, props: { space: space.id, action: "stack", tick: true } });
    else openOverlay({ mod: "xh-worktree", kind: "dialog", width: 560, height: 480, props: { space: space.id, folder: panes().find(p => p.focused)?.cwd, action: "open" } });
  }

  newSpace(machine, cx) {
    const on = machine === undefined ? spaces().find(s => s.active)?.machine ?? null : machine;
    if (on) { openOverlay({ mod: "xh-space-folder", kind: "dialog", width: 460, height: 420, props: { machine: on } }); return; }
    cx.spawn(async () => {
      const folder = await pickFolder({ prompt: "New space" });
      if (folder) run("space.new", { folder, machine: "" });
    });
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
    this.saveSynced("xh.spaceIcons", "Space icons", cx);
    this.saveSynced("xh.spaceGroups", "Space groups", cx);
  }

  // A JSON file in user/xh-spaces/ mirrored in shared `key` (space icons, space groups). The file is the truth at
  // start (a person may sync it between machines). A missing file keeps what this window already has; an unreadable one
  // turns saving off. Pickers only set shared state: this long-lived copy writes it back.
  loadSynced(key, path, parse, cx) {
    const st = this.synced[key] = { path, text: undefined, json: undefined, saving: false }; // json: what the file holds
    cx.spawn(async () => {
      try {
        const text = await readTextFile(`${appHome()}/${path}`);
        if (text !== null) {
          const value = parse(text);
          setShared(key, value);
          st.json = JSON.stringify(value);
        } else st.json = null;
        st.text = text;
      } catch (e) {
        console.log(`xh-spaces: not saving ${key}, ${path} is unreadable: ${e}`);
      }
    });
  }

  saveSynced(key, label, cx) {
    const st = this.synced[key];
    const value = shared(key);
    if (!st || st.json === undefined || st.saving || value === undefined) return;
    const json = JSON.stringify(value);
    if (json === st.json) return;
    st.saving = true;
    const path = `${appHome()}/${st.path}`;
    const text = JSON.stringify(value, null, 2) + "\n";
    cx.spawn(async () => {
      try {
        await saveText({ mkdir: fs.mkdir, readTextFile, writeTextFile }, path, text, st.text);
        st.text = text;
        st.json = json;
      } catch (e) {
        st.json = json; // don't retry every tick
        notify({ title: `${label} not saved`, body: `${st.path}: ${e}`, level: "error" });
      } finally {
        st.saving = false;
      }
    });
  }

  toggleFold(key, cx) {
    this.folds.has(key) ? this.folds.delete(key) : this.folds.add(key);
    try { localStorage.setItem("spaces.folds", JSON.stringify([...this.folds])); } catch {}
    cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const unsure = this.unsure.has(k);
        if ((this.git[k] || unsure) && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > (unsure ? UNSURE_RETRY : FALLBACK)) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        await this.checkAll(keys, cx);
      }
      const used = new Set(Object.values(this.git).filter(Boolean).map((g) => JSON.parse(g.repo)).filter(([on]) => !on).map(([, repo]) => repo));
      for (const repo of this.watching) if (!used.has(repo)) this.watching.delete(repo);
      this.refreshing = false;
      cx.notify();
    });
  }

  // This computer's places all at once; another machine's a few at a time (see REMOTE_CHECKS).
  async checkAll(keys, cx) {
    const byMachine = new Map();
    for (const k of keys) {
      const on = JSON.parse(k)[0];
      if (!byMachine.has(on)) byMachine.set(on, []);
      byMachine.get(on).push(k);
    }
    await Promise.all([...byMachine].map(async ([on, list]) => {
      if (!on) return Promise.all(list.map((k) => this.check(k, cx)));
      const worker = async () => { while (list.length) await this.check(list.shift(), cx); };
      await Promise.all(Array.from({ length: Math.min(REMOTE_CHECKS, list.length) }, worker));
    }));
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await Promise.all([
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      ]);
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        // Unsure keeps what it showed, as when the machine is away.
        if (/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) this.git[key] = null;
        else { this.unsure.add(key); this.git[key] ??= null; }
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await Promise.all([
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      ]);
      const name = repo.endsWith("/.git") ? base(repo.slice(0, -5)) : base(repo).replace(/\.git$/, "");
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    this.watching.add(repo);
    cx.spawn(async (cx) => {
      try {
        while (this.watching.has(repo)) {
          await watchFolder(repo);
          const mine = JSON.stringify([null, repo]);
          if (this.watching.has(repo)) this.refreshGit(Object.keys(this.git).filter((k) => this.git[k]?.repo === mine), cx);
        }
      } catch { this.watching.delete(repo); }
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "xh-menu", kind: "popup", width: 200, height: 340, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // XH: then by group (ungrouped first), so space.next/prev and alt-N follow the sidebar.
    const sorted = byGroup(out, groupsFile());
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    // XH: only reorder this computer's own spaces. Two windows on different machines can show both cores'
    // spaces, and their views can differ (a git check not back yet), so two writers swapped spaces forever.
    // Local spaces come first in Herdr's order, so local indexes are global ones too.
    const local = sorted.filter(r => !r.w.machine);
    const order = sp.filter(w => !w.machine).map(w => w.id);
    const target = local.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < local.length; i++) {
        const from = order.indexOf(local[i].w.id);
        if (from === i) continue;
        run("space.move", { id: local[i].w.id, index: i + 1 });
        moved.add(null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return sorted.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) return loading(null) && !rows.length ? [loadingRow(null)] : this.items(rows, null, t, collapsed);
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m, i) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(collapsed ? 13 : 14).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      // XH: a band, not a faint label, so crossing into another machine's spaces is hard to miss.
      // Remote: cyan wash and text, as on a remote pane's header. This computer: raised, plain text.
      const head = h_flex().id(`machine-${m ?? "local"}`).flex_none().items_center()
        .when(!collapsed, el => el.h(28).px(8).gap(7).rounded(4).border_1().text_size(12).font_semibold()
          .when(i > 0, el => el.mt(10))
          .bg(m ? REMOTE + "26" : t.raised).border_color(m ? REMOTE + "59" : t.border)
          .text_color(m ? REMOTE : t.foreground))
        .when(collapsed, el => el.h(26).text_size(11).text_color(m ? REMOTE : t.dim))
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(m ? REMOTE + "40" : t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); this.newSpace(m ?? null, cx); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.newSpace(m ?? null, cx))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) return [head];
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      return [cell(head), ...guidance, ...(folded ? [] : mine.length ? this.items(mine, m, t, collapsed) : [loading(m) ? loadingRow(m) : cell(empty)])];
    });
  }

  // XH: one machine's rows with group headers and folds. The rail has no headers or folds: a line between groups.
  items(rows, m, t, collapsed) {
    const mk = m ?? "local";
    if (collapsed) {
      return visible(rows, groupsFile(), new Set(), mk).flatMap((it, n) => it.kind === "group"
        ? (n > 0 ? [railCell(div().w(18).h(1).my(4).bg(t.border))] : [])
        : [this.compact(it.r, t)]);
    }
    return visible(rows, groupsFile(), this.folds, mk).map((it) => (it.kind === "group" ? this.groupHead(it, mk, t) : this.row(it.r, t, it)));
  }

  groupHead(it, mk, t) {
    return h_flex().id(`group-${mk}-${it.name}`).h(24).flex_none().mt(6).px(8).gap(6).items_center().rounded(6)
      .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => this.toggleFold(`g:${mk}:${it.name}`, cx))
      .child(svg(`mods/workspace-chrome/chevron-${it.folded ? "right" : "down"}.svg`).size(10).flex_none())
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(it.name))
      .when(it.folded && loud(it.status), (el) => el.child(div().flex_none().text_color(tone(t, it.status)).child(glyph(it.status))))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(String(it.count)));
  }

  // XH: a repo's fold control, at the end of its main checkout's row: +N and its worktrees' mark when folded.
  foldControl(r, it, t) {
    const key = `r:${r.w.machine ?? "local"}:${keyOf(r)}`;
    return h_flex().flex_none().gap(4).items_center()
      .when(it.folded, (el) => el
        .when(loud(it.kidStatus), (el) => el.child(div().text_color(tone(t, it.kidStatus)).child(glyph(it.kidStatus))))
        .child(div().px(5).rounded(4).bg(t.raised).text_size(10.5).text_color(t.muted).child(`+${it.kids}`)))
      .child(div().id(`fold-${r.w.id}`).size(16).flex().items_center().justify_center().rounded(4).text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        // The row's own press starts a drag or selects: this control keeps its press.
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.toggleFold(key, cx); })
        .child(svg(`mods/workspace-chrome/chevron-${it.folded ? "right" : "down"}.svg`).size(10)));
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const same = (a) => a.toLowerCase() === name.toLowerCase();
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_1()
      .min_w(0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  row(r, t, it) {
    const { w, i, g, tree } = r;
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      // XH: a cyan bar on another machine's rows, so the cue stays when its header has scrolled away.
      .when(Boolean(w.machine), (el) => el.child(remoteBar()))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).text_color(t.dim)))
          .when(!tree, el => el.child(spaceIcon(w.name)
            // An icon: drawn in the space's color, no tile.
            ? h_flex().size(18).flex_none().items_center().justify_center().text_color(fill)
              .child(svg(spaceIcon(w.name).path).size(spaceIcon(w.name).size))
            : h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff")
              .child([...w.name][0]?.toUpperCase() ?? "?")))
          .child(div().flex_shrink(0).max_w(150).truncate().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())
          .when(it?.kids > 0, (el) => el.child(this.foldControl(r, it, t))),
      );
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .when(Boolean(w.machine), (el) => el.child(remoteBar()))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  // XH: readTextFile, since fs refuses a path through a linked mod folder.
  checkWorktreeMod(cx) {
    cx.spawn(async () => {
      const text = await readTextFile(`${appHome()}/mods/xh-worktree/mod.json`).catch(() => null);
      if (shared(WORKTREE_MOD) !== (text !== null)) setShared(WORKTREE_MOD, text !== null);
    });
  }

  // XH: a space xh-worktree's helper opened on its machine's core, for a token this window holds
  // (focus.js): move there once it shows, then drop the token.
  followFocus(sp, cx) {
    const pending = shared(FOCUS);
    if (!pending?.length) return;
    const hits = focusMatches(pending, terminals(), sp);
    if (!hits.length) return;
    setShared(FOCUS, withoutTokens(pending, hits));
    cx.timer.after(0, () => {
      for (const h of hits) {
        run("space.select", { id: h.space });
        if (h.tab) run("tab.select", { id: h.tab });
      }
    });
  }

  render(cx) {
    // XH: the + menu's New space asks through shared state; its popup closes before a folder picker could answer.
    const req = shared("xh-spaces.newSpace");
    if (req && req !== this.newAt) { this.newAt = req; if (Date.now() - req < 5000) cx.timer.after(0, (cx) => this.newSpace(undefined, cx)); }
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    this.followFocus(sp, cx);
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    // XH: each space's repo, shared so other mods can tell same-named worktrees of different
    // repos apart: {[space id]: {repo, main, linked}}, main being the main checkout's space for a worktree.
    // A worktree space wears its main checkout's color, so a repo reads as one color everywhere.
    const ps = panes();
    const info = sp.map((w) => ({ w, g: this.git[where(w, ps)] ?? null })).filter((r) => r.g);
    const mainOf = new Map();
    for (const r of info) if (!r.g.linked && !mainOf.has(r.g.repo)) mainOf.set(r.g.repo, r.w.id);
    const repos = {};
    for (const r of info) {
      const main = r.g.linked ? mainOf.get(r.g.repo) ?? null : null;
      repos[r.w.id] = { repo: r.g.name, main, linked: r.g.linked };
      if (main && kept[main] && kept[r.w.id] !== kept[main]) { kept[r.w.id] = kept[main]; changed = true; }
    }
    if (changed) setShared("space.colors", kept);
    if (JSON.stringify(repos) !== JSON.stringify(shared("xh.spaceRepos") ?? {})) setShared("xh.spaceRepos", repos);
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        // XH: the Stack and + buttons sit together on the right.
        .child(h_flex().flex_none().items_center()
          .when(!collapsed && shared(WORKTREE_MOD) !== false, el => el.child(div().id("space-stack").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click(() => {
              const at = sp.find(w => w.active) ?? sp.find(w => (w.machine ?? null) === null);
              if (at) openOverlay({ mod: "xh-worktree", kind: "dialog", modal: true, width: 560, height: 580, props: { space: at.id, action: "stack" } });
            })
            .child(svg("mods/workspace-chrome/layers.svg").size(14))))
          .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => this.newSpace(undefined, cx)).child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always")
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(this.grouped(t, collapsed)));
  }
}
