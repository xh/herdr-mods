// Context menus (Herdr's items, plus for spaces: Icon… opens xh-icon-picker, Next color, Group… opens xh-group-picker). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "stack" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, terminals, spaces, panes, exec, shared, setShared } from "herdr";

// XH: the space color order in xh-spaces. Keep in step. A worktree space wears its main checkout's color, so it gets no item.
const COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
function nextColor(space) {
  const colors = shared("space.colors") ?? {};
  const i = COLORS.indexOf(colors[space]);
  setShared("space.colors", { ...colors, [space]: COLORS[(i + 1) % COLORS.length] });
}

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// The running stack a space is in: the xh.stack label of a live terminal there, else null.
// herdr.space labels hold the id local to the terminal's machine, without the app's `machine/`.
function stackOf(id) {
  const sp = spaces().find((s) => s.id === id);
  if (!sp) return null;
  const m = sp.machine ?? null;
  const local = m && id.startsWith(`${m}/`) ? id.slice(m.length + 1) : id;
  const mine = (a) => (m ? a.startsWith(`${m}/`) : !a.includes("/"));
  const t = terminals().find((x) => x.state === "live" && x.labels?.["xh.stack"] && x.labels["herdr.space"] === local && mine(x.address ?? ""));
  return t ? t.labels["xh.stack"] : null;
}

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      return [
        ...(inTab
          ? [
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? [["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab":
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        ["Close", "tab.close", { id: tg.id }],
      ];
    case "space": {
      const stack = stackOf(tg.id);
      // XH: xh-spaces records whether xh-worktree is installed. Its items open it by name.
      const wt = shared("xh-spaces.worktreeMod") !== false;
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ["Icon…", "xh-icon", { space: tg.id }],
        ...(git !== "linked" ? [["Next color", "xh-color", { space: tg.id }], ["Group…", "xh-group", { space: tg.id }]] : []),
        ...(wt && git ? [["Worktree…", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(wt && git ? [["Stack…", "worktree", { space: tg.id, action: "stack", tick: true }]] : []),
        ...(wt && stack ? [["Add repo to stack…", "worktree", { space: tg.id, action: "stack", name: stack }]] : []),
        ...(wt && stack ? [["Tear down stack…", "worktree", { space: tg.id, action: "stack", name: stack, teardown: true }]] : []),
        ...(wt && git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        ["Close", "space.close", { id: tg.id }],
      ];
    }
    // XH: a stack's header in xh-agents. Target: { id: a space in the stack, stack: its name }.
    case "stack":
      return [
        ["Add repo to stack…", "worktree", { space: tg.id, action: "stack", name: tg.stack }],
        ["Tear down stack…", "worktree", { space: tg.id, action: "stack", name: tg.stack, teardown: true }],
      ];
    default:
      return [
        ["New space", "space.new", {}],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

function menuIcon(command) {
  if (command === "xh-icon") return "mods/xh-icon-picker/solid/icons.svg";
  if (command === "xh-color") return "mods/xh-icon-picker/lucide/palette.svg";
  if (command === "xh-group") return "mods/xh-icon-picker/lucide/folder.svg";
  const name = command.endsWith(".close") ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "app.help" ? "terminal" : command === "app.theme" ? "settings" : command === "pane.split" ? "panel-right" : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(i, cx) {
    const it = items(props(), this.git)[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "xh-icon") openOverlay({ mod: "xh-icon-picker", kind: "dialog", width: 420, height: 474, props: it[2] });
    else if (it[1] === "xh-color") nextColor(it[2].space);
    else if (it[1] === "xh-group") openOverlay({ mod: "xh-group-picker", kind: "dialog", width: 320, height: 340, props: it[2] });
    else if (it[1] === "worktree") openOverlay({ mod: "xh-worktree", kind: "dialog", ...(it[2].action === "stack" ? { width: 560, height: 580, modal: true } : it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 300 }), props: it[2] });
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i > 0 && (it[1].endsWith(".close") || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme")), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(i, cx))
            .child(svg(it[2]?.action === "stack" ? "mods/workspace-chrome/layers.svg" : menuIcon(it[1])).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().child(it[0]))
            .child(div().text_size(11).text_color(t.dim).child(shortcut(it[1], it[2])))),
        ),
      );
  }
}
