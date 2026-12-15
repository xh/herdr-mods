// Agents in grouped or priority views; parents take their most urgent sub-agent's place.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { square } from "./square.js";
import { LOGIN } from "./login.js";
import { serversByOwner, serverName, isInline, crashed } from "./servers.js";
import { stackIndex, orderMembers } from "./stacks.js";
import { agents, terminals, panes, focused, spaces, run, hc, home, notify, theme, shared, setShared, setAgentOrder, window, layout, openOverlay } from "herdr";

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

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
// XH: three sorts. The header button cycles through them, each tooltip naming the next.
const SORTS = [
  { id: "priority", label: "Sorted by priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "folder" },
  { id: "stacks", label: "Grouped by stack", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const nextSort = (s) => SORTS[(SORTS.indexOf(s) + 1) % SORTS.length];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

// A tree entry is an hc terminal ({t}) or a Hoist server an agent started ({server: {stack, proc}}).
const entryKey = (s) => (s.server ? `srv-${s.server.stack.root}-${s.server.proc}` : s.t.address);

function subColor(t, k, st) {
  if (k.state !== "live") return k.exit_code || k.signal ? t.blocked : t.dim;
  if (st === "blocked") return t.blocked;
  if (st === "working") return t.working;
  if (st === "idle") return t.idle ?? t.dim;
  return t.done; // Running: the theme's done green, as the server status bar shows it.
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// XH: one column of tree lines ("├", "└", "│" or "" for blank), as tall as its row.
// A tee and a pass-through span the whole row, so lines join across rows; an elbow
// reaches 3px up into the row above to meet the text it hangs from.
const LINE = 1.5;
// XH: leaf row heights: agents, then sub-terminals. Trimmed from 30 / 26.
const ROW_H = 27;
const SUB_H = 23;
function treeCol(t, l, h, mid = Math.round(h / 2)) {
  const c = t.input;
  const col = v_flex().w(18).h_full().flex_none().pl(6);
  if (l === "│") return col.child(div().h_full().border_l(LINE).border_color(c));
  if (l === "├") return col.child(div().h_full().w(8).border_l(LINE).border_color(c).child(div().h(mid).border_b(LINE).border_color(c)));
  if (l === "└") return col.child(div().mt(-3).h(mid + 3).w(8).border_l(LINE).border_b(LINE).rounded_bl(5).border_color(c));
  return col;
}
// XH: a space's mark, as the spaces sidebar draws it but smaller: its icon in its color,
// else its letter on a tile of that color. Colors come from xh-spaces ("space.colors"),
// icons from the icon picker ("xh.spaceIcons"). Tree lines hang from its center.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
function spaceMark(t, id, name, iconName = name) {
  const c = (shared("space.colors") ?? {})[id] ?? "ansi6";
  const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
  const icons = shared("xh.spaceIcons") ?? {};
  const v = icons[iconName] ?? icons[name];
  const box = h_flex().size(13).flex_none().items_center().justify_center();
  if (v) return box.text_color(fill).child(v.startsWith("lucide:")
    ? svg(`mods/xh-icon-picker/lucide/${v.slice(7)}.svg`).size(13)
    : svg(`mods/xh-icon-picker/solid/${v}.svg`).size(12));
  return box.rounded(3).bg(fill).text_size(8.5).font_bold().text_color("#ffffff").child([...iconName][0]?.toUpperCase() ?? "?");
}
const treeLines = (t, lines, h, mid) => h_flex().h_full().flex_none().children(lines.map((l) => treeCol(t, l, h, mid)));
// XH: two-line agent rows (priority and pinned): space on top, session and branch below.
// The tree elbow meets the top line's middle.
const ROW2_H = 44;
const ROW2_MID = 14;

// XH: a space as a repo sees it, from xh-spaces' shared "xh.spaceRepos". A worktree space
// names its repo (its main checkout's space, else the repo folder) and wears that repo's icon.
// names: space id -> name, read once per render.
function repoOf(id, name, names) {
  const r = (shared("xh.spaceRepos") ?? {})[id];
  if (!r?.linked) return { repo: null, iconName: name };
  const repo = (r.main && names.get(r.main)) || r.repo;
  return { repo, iconName: repo };
}

// XH: a stack's right-click menu (xh-menu): add a repo, tear down. Both open xh-worktree's Stack
// dialog from one of the stack's open spaces (the lead's if open).
function stackMenu(stack) {
  const open = new Set(spaces().map((s) => s.id));
  const id = [stack.leadSpace, ...stack.repoOf.keys()].find((x) => x && open.has(x));
  if (!id) return notify({ title: "No open space for this stack", level: "error" });
  openOverlay({ mod: "xh-menu", kind: "popup", width: 200, height: 340, props: { tab: "stack", target: { id, stack: stack.name } } });
}

export default class Agents extends View {
  init(_props, cx) {
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts. Only for agents
    // whose core reports no `since` (older remote cores).
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps agents whose state changed, for agents with no `since`. Done and idle count as one:
  // looking at a finished agent turns done into idle, and looking isn't the agent doing anything.
  // The core's `since` follows the same rule.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      if (a.since != null) continue;
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    // XH: the core's time is the same on every Mac and survives restarts. Ours is the fallback.
    return a.since ?? this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it, then the
  // Hoist servers it started (xh-server's owner, from the xh-servers status bar's shared status).
  tree(all, addr, lead = []) {
    const kids = [
      ...all.filter((k) => k.parent === addr && k.state === "live").map((k) => ({ t: k })),
      ...(this.servers?.get(addr) ?? []).map((server) => ({ server })),
    ];
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      const entry = { ...k, lines: [...lead, last ? "└" : "├"] };
      return k.server ? [entry] : [entry, ...this.tree(all, k.t.address, [...lead, last ? "" : "│"])];
    });
  }

  // A server's square: green running, pulsing while starting or stopping, red after a crash.
  serverSquare(t, { stack, proc }, size) {
    const e = stack[proc];
    if (e.state === "stopped") return square(t.blocked, size);
    if (e.state === "stopping") return square(t.dim, size, { pulse: true });
    return square(e.state === "running" ? t.done : t.working, size, { inline: isInline(stack, proc), pulse: e.state === "starting" });
  }

  // XH: a server's live log (xh-server logs -f) in a peek. One hidden hc terminal per server,
  // found again by name, so a second click reuses it. It follows the log across restarts.
  // XH: on the servers' machine (shared xh-servers' machine, null: this computer), through the
  // login shell so nvm's node is found (login.js).
  openLog(cx, { stack, proc }) {
    const name = `xh-log-${serverName(stack, proc)}`;
    const on = shared("xh-servers")?.machine ?? null;
    const here = (a) => (on ? a.startsWith(`${on}/`) : !a.includes("/"));
    const open = terminals().find((k) => k.name === name && k.state === "live" && here(k.address ?? ""));
    if (open) return this.peek(open.address);
    cx.spawn(async () => {
      const r = await hc(["run", "--bg", "--json", "--name", name, ...(on ? ["--on", on] : ["--cwd", home()]), "--",
        ...LOGIN, "xh-server", "logs", proc, "-f", "-n", "200", "--dir", stack.root]);
      let addr = null;
      try { addr = JSON.parse(r.stdout)?.address; } catch {}
      if (addr) this.peek(addr);
      else notify({ title: "Couldn't open the server log", body: (r.stderr || r.stdout).trim(), level: "error" });
    });
  }

  serverRow(t, s, lead) {
    const { stack, proc } = s.server;
    const e = stack[proc];
    const inline = isInline(stack, proc) && e.state !== "stopped";
    return h_flex()
      .id(entryKey(s))
      .pl(8)
      .pr(8)
      .rounded(8)
      .h(SUB_H)
      .flex_none()
      .items_center()
      .text_size(12.5)
      .hover((st) => st.bg(t.hover))
      .tooltip(crashed(e) ? `Exited with code ${e.exitCode}. Click for its log.` : "Click for its live log")
      .on_click((_e, cx) => this.openLog(cx, s.server))
      .child(treeLines(t, [...lead, ...s.lines], SUB_H))
      .child(this.serverSquare(t, s.server, 8).mr(8))
      .child(h_flex().flex_1().min_w(0).gap(5).font_family("Geist Mono").text_size(11.5)
        .child(div().min_w(0).truncate().text_color(t.dim).child(serverName(stack, proc)))
        .when(inline, (el) => el.child(div().flex_none().text_color(t.dim).child("(inline)"))))
      .when(crashed(e), (el) => el.child(div().flex_none().text_size(11).text_color(t.blocked).child(`exit ${e.exitCode}`)));
  }

  subRow(t, s, shown, compact, lead) {
    if (s.server) return this.serverRow(t, s, lead);
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(8)
      .pr(8)
      .rounded(8)
      .h(SUB_H)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .child(treeLines(t, [...lead, ...s.lines], SUB_H))
      // XH: a small status square in place of the program icon. Agents use their status color;
      // plain programs are green while running, red on a failed exit, dim when ended.
      .child(square(subColor(t, k, st), 8).mr(8))
      // XH: sub-terminal names in a mono font built for small sizes. Dim, like the session and
      // branch line, so the row's top line leads.
      .child(div().flex_1().min_w(0).truncate().font_family("Geist Mono").text_size(11.5)
        .text_color(on ? t.foreground : t.dim)
        .child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    // XH: Hoist servers by the agent that started them (xh-server --owner / XH_SERVER_OWNER).
    this.servers = serversByOwner(shared("xh-servers"));
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).filter((s) => s.t).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    // XH: "this computer only" hides agents on other machines (`laptop/t4`), pinned ones too.
    const localOnly = !!shared("xh-agents.localOnly");
    const hiddenRemote = localOnly ? list.filter((a) => a.address.includes("/")).length : 0;
    if (localOnly) list = list.filter((a) => !a.address.includes("/"));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => (s.t ? RANK[kidStatus(s.t, this.listed)] ?? 0 : 0)))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    // XH: "active only" hides idle agents; working, done (unseen) and blocked stay, and so do pinned ones.
    const activeOnly = !!shared("xh-agents.activeOnly");
    const hiddenIdle = activeOnly ? list.filter((a) => !a.pinned && rankOf(a) <= RANK.idle).length : 0;
    if (activeOnly) list = list.filter((a) => a.pinned || rankOf(a) > RANK.idle);
    const pinned = list.filter((a) => a.pinned);
    let rest = list.filter((a) => !a.pinned);
    // XH: grouped by stack. Each stack's agents, lead's space first, then the rest ("Unstacked").
    const names = new Map(spaces().map((s) => [s.id, s.name]));
    const byStack = sort.id === "stacks";
    let stackGroups = [];
    let loose = rest;
    this.stackRows = new Map();
    if (byStack) {
      const idx = stackIndex(all, spaces(), shared("xh.spaceRepos") ?? {});
      const role = new Map(all.filter((k) => k.labels?.["xh.stack"]).map((k) => [k.address, k.labels["xh.stack.role"]]));
      const found = new Map(idx.stacks.map((s) => [s.key, []]));
      loose = [];
      for (const a of rest) {
        const k = idx.spaceStack.get(a.space);
        if (k) found.get(k).push(a);
        else loose.push(a);
      }
      stackGroups = idx.stacks.filter((s) => found.get(s.key).length).map((s) => {
        const repoName = (id) => s.repoOf.get(id) ?? repoOf(id, names.get(id) ?? "", names).repo ?? names.get(id) ?? "";
        const members = orderMembers(s, found.get(s.key), repoName, (addr) => role.has(addr));
        for (const a of members) this.stackRows.set(a.address, { repo: repoName(a.space), lead: role.get(a.address) === "lead" });
        return { id: `stk-${s.key}`, stack: s, label: s.name, status: null, members };
      });
      rest = [...stackGroups.flatMap((g) => g.members), ...loose];
    }
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    // XH: rows hang from their group header by tree lines, and sub-terminals from their row.
    const withKids = (a, i, members) => {
      const last = i === members.length - 1;
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs, [last ? "└" : "├"]);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority, [last ? "" : "│"]))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => (s.t ? kidStatus(s.t, this.listed) : null));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        // XH: folded, one small status square per sub-terminal instead of a count.
        .when(!open, (el) => el.children(subs.map((s) => (s.server
          ? this.serverSquare(t, s.server, 6)
          : square(subColor(t, s.t, kidStatus(s.t, this.listed)), 6)))));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const paneList = panes();
    const leads = leadPanes(paneList);
    // XH: each agent's branch, from its pane's live folder.
    const branchOf = new Map(paneList.map((p) => [p.pane, p.branch]));
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    const mark =(id, name) => spaceMark(t, id, name, repoOf(id, name, names).iconName);
    // "repo › space" for a worktree space, else the space's name.
    const crumbs = (id, name) => { const { repo } = repoOf(id, name, names); return repo ? [repo, name] : [name]; };
    // XH: clipped, so a label squeezed to nothing hides its icon too instead of drawing it over the time.
    const secondary = (t, icons, text) => h_flex().min_w(0).overflow_x_hidden().ml(3).gap(3).items_center().text_size(11.5).text_color(t.dim)
      .children(icons.map(i => svg(`mods/xh-agents/${i}.svg`).size(11).flex_none()))
      .child(div().min_w(0).truncate().child(text));
    const row = (a, i, subs = [], lines = []) => {
      const branch = branchOf.get(a.pane);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .px(8)
          .flex_none()
          .items_center()
          .gap(4)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      // XH: the session, the same string in both sorts: a named tab or the agent's title, else the
      // program's name. Two-line rows (priority, pinned) show it on their second line, grouped rows
      // as their name.
      const session = more ?? (a.program?.name || label(a));
      const kidsShown = subs.length > 0 && !this.folded.has(a.address);
      // XH: the top line, in every sort: a 13px lead (space mark, else session icon), the label,
      // then machine, fold, time and status.
      const topLine = (lead, label) => h_flex().h(20).min_w(0).gap(6).items_center()
        .child(lead)
        .child(h_flex().flex_1().min_w(0).gap(4).items_center().children(label))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned));
      // XH: the second line, in every sort: smaller and dim, indented to the top line's label.
      const secondLine = () => h_flex().w_full().h(16).min_w(0).pl(19).gap(10).items_center();
      let top, bottom = null;
      const inStack = !isPinned && this.stackRows.get(a.address);
      if (inStack) {
        // XH: a stack member. Top: the space's mark and its repo, a star on the stack's lead.
        // Below: the session. No branch: every member is on the stack's branch.
        top = topLine(mark(a.space, a.space_name || label(a)), [
          ...(inStack.lead ? [div().flex_none().text_color(t.accent).child("★")] : []),
          div().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(inStack.repo)]);
        bottom = secondLine().child(secondary(t, ["session"], session).ml(0));
      } else if (full) {
        // Top: the space as breadcrumbs (repo › worktree) after its repo's mark.
        // Below: the session and the branch, each led by an icon, one label when they read the same.
        const path = a.space_name ? crumbs(a.space, a.space_name) : [label(a)];
        top = topLine(mark(a.space, a.space_name || label(a)), [
          ...(path.length > 1 ? [
            div().min_w(0).max_w(120).flex_shrink(0.01).truncate().text_color(t.muted).child(path[0]),
            div().flex_none().text_color(t.dim).child("\u203a")] : []),
          div().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(path.at(-1))]);
        const same = session === branch;
        bottom = secondLine()
          .when(same, el => el.child(secondary(t, ["session", "branch"], session).ml(0)))
          // The session gives way first; the branch keeps up to 150px.
          .when(!same, el => el.child(secondary(t, ["session"], session).ml(0)))
          .when(Boolean(branch) && !same, el => el.child(secondary(t, ["branch"], branch).ml(0).max_w(150).flex_none()));
      } else {
        // Grouped: the space is the header above. Top: the session, led by its icon where the
        // two-line rows have the space's mark. Below: the branch, as on the two-line rows.
        top = topLine(
          h_flex().size(13).flex_none().items_center().justify_center().text_color(t.dim).child(svg("mods/xh-agents/session.svg").size(12)),
          [div().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(session)]);
        if (branch) bottom = secondLine().child(secondary(t, ["branch"], branch).ml(0));
      }
      const shell = (h) => h_flex()
        .id(`ag-${a.address}`)
        .relative()
        .pl(8)
        .pr(8)
        .h(h)
        .flex_none()
        .rounded(8)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }));
      // XH: no program icon (every agent is Claude here); tree lines take its place.
      // A grouped row with no branch (not in a git repo) stays one line.
      if (!bottom) return shell(ROW_H).items_center().child(treeLines(t, lines, ROW_H)).child(top.flex_1());
      return shell(ROW2_H)
        .child(treeLines(t, lines, ROW2_H, ROW2_MID))
        // Sub-terminals hang from the lead icon: a line from under it down to the next row.
        .when(kidsShown, el => el.child(div().absolute().left(32).top(24).bottom(0).border_l(LINE).border_color(t.input)))
        .child(v_flex().flex_1().min_w(0).h_full().pt(4).gap(1).child(top).child(bottom));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    // XH: by stack, the stacks first, then an "Unstacked" section over the other spaces' groups.
    if (byStack) {
      groups.push(...stackGroups);
      if (loose.length && stackGroups.length) groups.push({ id: "unstacked", label: "Unstacked", section: true, status: null, members: loose });
    }
    const parent = byStack && stackGroups.length ? "unstacked" : null;
    for (const a of byStack ? loose : rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, parent, space: byPriority ? null : a.space, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .when(Boolean(g.stack), (el) => el.on_mouse_down("right", () => stackMenu(g.stack)))
        .when(Boolean(g.space), (el) => el.child(mark(g.space, g.label)))
        // XH: a stack's header: the stack icon and its name, a machine tag when it lives elsewhere.
        .when(Boolean(g.stack), (el) => el.child(svg("mods/workspace-chrome/layers.svg").size(13).flex_none().text_color(t.muted)))
        .child(div().truncate().text_color(g.stack ? t.foreground : (t[g.status] ?? t.dim)).child(g.space ? crumbs(g.space, g.label).join(" \u203a ") : g.label))
        .when(Boolean(g.stack?.machine), (el) => el.child(div().text_size(10).text_color(t.dim).child(g.stack.machine)))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    // XH: the header's expand/collapse-all button folds every group, or opens everything.
    const anyOpen = groups.some((g) => !this.folded.has(g.id));
    const toggleAll = (_e, cx) => {
      if (anyOpen) for (const g of groups) this.folded.add(g.id);
      else this.folded.clear();
      cx.notify();
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => {
        // XH: a folded "Unstacked" section hides its space groups; the section has no rows of its own.
        if (g.parent && this.folded.has(g.parent)) return [];
        if (g.section) return [header(g)];
        return [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))];
      });

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
            .child(
              h_flex().gap(10).items_center()
              .child(
                div()
                  .id("ag-fold-all")
                  .text_color(t.dim)
                  .hover((s) => s.text_color(t.foreground))
                  .on_click(toggleAll)
                  .tooltip(anyOpen ? "Collapse all" : "Expand all")
                  .child(svg(`mods/xh-agents/${anyOpen ? "chevrons-down-up" : "chevrons-up-down"}.svg`).size(13)),
              )
              .child(
                div()
                  .id("ag-filter")
                  .text_size(11)
                  .text_color(activeOnly ? t.accent : t.dim)
                  .hover((s) => s.text_color(activeOnly ? t.accent : t.foreground))
                  .on_click(() => setShared("xh-agents.activeOnly", !activeOnly))
                  .tooltip(activeOnly ? `Showing active agents (${hiddenIdle} idle hidden). Click to show all.` : "Show only active agents")
                  .child(svg("mods/xh-agents/activity.svg").size(13)),
              )
              .child(
                div()
                  .id("ag-local")
                  .text_color(localOnly ? t.accent : t.dim)
                  .hover((s) => s.text_color(localOnly ? t.accent : t.foreground))
                  .on_click(() => setShared("xh-agents.localOnly", !localOnly))
                  .tooltip(localOnly ? `Showing this computer's agents (${hiddenRemote} on other machines hidden). Click to show all.` : "Show only this computer's agents")
                  .child(svg("mods/workspace-chrome/monitor.svg").size(13)),
              )
              .child(
              div()
                .id("ag-sort")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(() => setShared("agents.sort", nextSort(sort).id))
                .tooltip(`${sort.label}. Click for ${nextSort(sort).label.toLowerCase()}.`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
              ),
            ),
        ),
      )
      .when((activeOnly || localOnly) && list.length === 0 && !collapsed, (el) =>
        el.child(div().px(16).text_size(12).text_color(t.dim).child(
          [activeOnly && "No active agents", localOnly && !activeOnly && "No agents on this computer", hiddenIdle && `${hiddenIdle} idle hidden`, hiddenRemote && `${hiddenRemote} on other machines hidden`]
            .filter(Boolean).join(". ") + ".")),
      )
      .when(!activeOnly && !localOnly && list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
