// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "xh-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.
// XH: clone of Herdr's pane. An xh-reader pane shows its current doc's name and folder (shared
// "xh-reader.titles", by tab) instead of the mod's name.
// XH: the focused pane's header has a 2px bar in its space's color.
// XH: a pane on another machine gets a cyan-washed header and a machine badge, so typing into a
// remote terminal (localhost servers, 1Password prompts) is hard to mistake for a local one.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, shared, spaces } from "herdr";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

// XH: cyan, a cool hue the warm XH chrome never uses, so a remote pane reads as "away" at a glance.
const REMOTE = "#1ec8e8";

const spaceOf = (tab) => spaces().find((s) => s.tabs.some((tb) => tb.id === tab)) ?? null;

// XH: the space's color, as xh-spaces assigns it (shared "space.colors"; a worktree wears its repo's).
// Same table as xh-spaces, xh-tabs and xh-agents: keep them in step.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
function spaceColor(t, space) {
  const c = space && (shared("space.colors") ?? {})[space.id];
  if (!c) return null;
  return c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? null);
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/xh-pane/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const doc = p.mod === "xh-reader" ? shared("xh-reader.titles")?.[p.tab] ?? null : null;
    const name = p.mod === "xh-reader"
      ? (doc?.file ? doc.file.slice(doc.file.lastIndexOf("/") + 1) : "Reader")
      : ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const where = doc?.file ? (doc.on ? doc.file.slice(0, doc.file.lastIndexOf("/")) : folder(doc.file.slice(0, doc.file.lastIndexOf("/")) || "/")) : folder(p.cwd);
    const pic = p.mod === "xh-reader" ? svg("mods/xh-reader/icons/book-open.svg").size(14).flex_none().text_color(t.dim) : icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const space = spaceOf(p.tab);
    const machine = space?.machine ?? null;
    // XH: the focused pane's header carries a bar in its space's color on its outer edge.
    const bar = p.focused ? spaceColor(t, space) : null;
    return h_flex()
      .id(`pane-head-${pane}`)
      .relative()
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(machine ? REMOTE + "38" : t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(machine ? REMOTE + "a6" : t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(bar), el => el.child(div().absolute().left(0).right(0).h(2).bg(bar)
        .when(bottom, b => b.bottom(0)).when(!bottom, b => b.top(0))))
      .when(Boolean(machine), (el) => el.child(div().flex_none().px(6).h(16).flex().items_center().rounded(4)
        .bg(REMOTE).text_size(10.5).font_semibold().text_color("#0a0a0a").child(machine)))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(where))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
