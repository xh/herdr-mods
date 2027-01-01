import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, terminals, run, hc, checking, openOverlay, theme, window, shared, setShared, layout, settings } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// XH: the active tab's underline takes its space's color, as the spaces sidebar shows it.
// The spaces mod assigns colors (shared "space.colors"); until it has, use the accent.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
function spaceColor(t, space) {
  const c = space && (shared("space.colors") ?? {})[space.id];
  if (!c) return t.accent;
  return c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
}

export default class Tabs extends View {
  init() {
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    this.perSpace = {};
  }

  // Side blocks are remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing one records it.
  // key: localStorage key. now: the block's state (null = closed). wanted: maps a stored
  // state to one that can be shown. apply: shows a state. chosen: optional, called with the new
  // state when the user opened or closed the block, not when a space switch restored it.
  syncPerSpace(key, space, now, wanted, apply, chosen) {
    if (!space) return;
    const st = this.perSpace[key] ??= { map: JSON.parse(localStorage.getItem(key) ?? "{}") };
    if (space.id !== st.space) {
      const first = st.space === undefined;
      st.space = space.id; st.pending = null;
      if (!(first && !(space.id in st.map))) {
        const want = wanted(st.map[space.id] ?? null);
        if (want !== now) {
          st.pending = { want, until: Date.now() + 1000 };
          apply(want);
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (st.pending) {
      if (st.pending.want !== now && Date.now() < st.pending.until) return;
      st.pending = null;
    }
    if (st.map[space.id] === now) return;
    st.map[space.id] = now;
    localStorage.setItem(key, JSON.stringify(st.map));
    chosen?.(now);
  }

  // XH: keep each agent tab's real name in step with its agent's terminal title (Claude Code's
  // session name, which follows /rename). Only tabs nobody named by hand: unnamed ones, ones the
  // + menu named after the agent ("Claude Code"), and ones this sync named before.
  // XH: "named before" lives in the agent terminal's label xh.tab-name, which every window sees.
  // Two windows on different machines can show the same tabs, and both run this sync. A record in
  // one window's shared.json alone made a tab the other window renamed look hand-named here, so it
  // stopped following /rename.
  // shared "xh-tabs.synced" is the old per-window record, still read.
  syncTabNames() {
    const synced = shared("xh-tabs.synced") ?? {};
    const labels = new Map(terminals().map(t => [t.address, t.labels ?? {}]));
    let changed = false;
    for (const space of spaces()) for (const tab of space.tabs) {
      const agentPane = panes().find(p => p.tab === tab.id && p.program?.agent);
      if (!agentPane) continue;
      const program = agentPane.program?.name;
      const title = agentPane.title?.replace(/^[^\p{L}\p{N}]+/u, "").trim();
      if (!title || title === program || title === tab.name) continue;
      const label = labels.get(agentPane.terminal)?.["xh.tab-name"];
      const ours = !tab.named || tab.name === program || tab.name === label || tab.name === synced[tab.id];
      if (!ours || this.renaming?.[tab.id] === title) continue;
      (this.renaming ??= {})[tab.id] = title;
      run("tab.rename", { id: tab.id, name: title });
      if (agentPane.terminal && !checking()) hc(["label", agentPane.terminal, `xh.tab-name=${title}`]).catch(() => {});
      synced[tab.id] = title;
      changed = true;
    }
    if (changed) setShared("xh-tabs.synced", synced);
  }

  // XH: tabs in the order last shown, newest first, in shared "xh-tabs.recent". xh-picker (cmd-p)
  // sorts by it. Kept here because the tab bar is always on screen and renders on every focus change.
  recordRecentTab() {
    const tab = spaces().find(p => p.active)?.tabs.find(tb => tb.active)?.id;
    const recent = shared("xh-tabs.recent") ?? [];
    if (!tab || recent[0] === tab) return;
    const live = new Set(spaces().flatMap(p => p.tabs.map(tb => tb.id)));
    setShared("xh-tabs.recent", [tab, ...recent.filter(id => id !== tab && live.has(id))].slice(0, 100));
  }

  render() {
    this.syncTabNames();
    this.recordRecentTab();
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const underline = spaceColor(t, space);
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const program = panes().find(p => p.tab === c.id && p.program?.agent)?.program ?? panes().find(p => p.tab === c.id)?.program;
      const name = c.named ? c.name : program?.name ?? c.name;
      // XH: flat tabs, the active one marked by a 3px accent underline (no fill).
      return h_flex().id(`tab-${c.id}`).h_full().px(10).pt(3).gap(7).items_center().flex_none().text_size(13)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border_b(3).border_color(c.active ? underline : "#00000000").text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.text_color(t.foreground))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // XH: the review mod's panel replaces Herdr's Files and Changes panels, so neither is offered or restored.
    // cmd-shift-b still toggles the old panel.
    const enabled = (shared("workspace.panels") ?? ["files", "changes"]).filter(id => id !== "changes" && id !== "files");
    if (panel) this.syncPerSpace("panels", space, panel.hidden ? null : body?.active ?? null,
      v => enabled.includes(v) ? v : null,
      want => {
        if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
        else run("layout.hide", { id: "panel" });
      });
    // XH: the review block too, so opening it in one space doesn't leave it open in the others.
    const review = find(root, "review");
    if (review) this.syncPerSpace("reviews", space, review.hidden ? null : "open", v => v,
      want => run(want ? "layout.show" : "layout.hide", { id: "review" }),
      // XH: opening it (button or cmd-r) gives it the keyboard, so its keys work at once.
      now => { if (now) run("review.focus"); });
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(24).px(8).gap(5).flex_none().items_center().rounded(4)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    // XH: toggles the review mod's block (also cmd-r).
    const reviewButton = () => h_flex().id("panel-review").h(24).px(8).gap(5).flex_none().items_center().rounded(4)
      .text_size(12).bg(!review.hidden ? t.selected : t.chrome).text_color(!review.hidden ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
      .on_click(() => run("layout.toggle", { id: "review" }))
      .child(svg("mods/changes/changes.svg").size(14)).child("Review");
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(0).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "xh-new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(Boolean(review), el => el.child(reviewButton()))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/xh-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/xh-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/xh-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
