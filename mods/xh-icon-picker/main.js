// Pick an icon for a space's avatar in xh-spaces, from Lucide (outline) or Font Awesome
// Free Solid. Opened by xh-menu's Icon… as a dialog with props { space }. Icons are kept by
// space name in user/xh-spaces/space-icons.json (written by xh-spaces), so they survive updates. A value is "lucide:<name>" or a bare Font Awesome name.
// The SVGs ship as bundles (icons.json, *-svg-*.json). xh-spaces unpacks them into user/xh-icon-picker/<hash>/ and
// shares that folder as `xh.iconDir`. Until then this shows a notice: it never unpacks, since closing cancels its tasks.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, spaces, shared, setShared, appHome, readTextFile } from "herdr";
import { iconPath } from "./icon-path.js";

const DIR = "mods/xh-icon-picker";
const COLS = 9, CELL = 40, MAX = 45 * COLS; // a plain list: cap what it draws
const SETS = {
  lucide: { label: "Lucide", prefix: "lucide:", size: 20 },
  solid: { label: "Font Awesome", prefix: "", size: 18 },
};
const setOf = (value) => (value?.startsWith("lucide:") ? "lucide" : "solid");

export default class XhIconPicker extends View {
  init(_props, cx) {
    this.index = {}; // set -> [name, search terms]
    this.query = "";
    this.hover = null;
    this.space = spaces().find(s => s.id === props()?.space);
    const current = (shared("xh.spaceIcons") ?? {})[this.space?.name];
    let last = null;
    try { last = localStorage.getItem("set"); } catch {}
    this.set = current ? setOf(current) : SETS[last] ? last : "lucide";
    this.input = InputState.new({ placeholder: "Search icons…" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value().trim().toLowerCase(); cx.notify(); });
    this.input.on("submit", () => { const first = this.matches()[0]; if (first) this.pick(first); });
    this.input.focus();
    this.load(cx);
  }

  load(cx) {
    const set = this.set;
    if (this.index[set]) return;
    this.index[set] = [];
    cx.spawn(async (cx) => {
      // readTextFile, not fs: fs refuses a mod folder that is a link out of the app home.
      try { this.index[set] = JSON.parse(await readTextFile(`${appHome()}/${DIR}/${set}-index.json`) ?? "[]"); } catch { this.index[set] = []; }
      cx.notify();
    });
  }

  choose(set, cx) {
    this.set = set;
    this.hover = null;
    try { localStorage.setItem("set", set); } catch {}
    this.load(cx);
    this.input.focus();
    cx.notify();
  }

  // Every word must match the name or a search term. Name matches first.
  matches() {
    const index = this.index[this.set] ?? [];
    const words = this.query.split(/\s+/).filter(Boolean);
    if (!words.length) return index.map(([n]) => n);
    const hits = index.filter(([n, terms]) => words.every(w => n.includes(w) || terms.includes(w)));
    const rank = ([n]) => (n === words[0] ? 0 : n.startsWith(words[0]) ? 1 : n.includes(words[0]) ? 2 : 3);
    return hits.sort((a, b) => rank(a) - rank(b)).map(([n]) => n);
  }

  // Shared state only: xh-spaces saves it to user/xh-spaces/space-icons.json. Closing ends this copy's
  // tasks, so a save started here could be lost.
  pick(name) {
    const space = this.space?.name;
    if (space) {
      const icons = { ...(shared("xh.spaceIcons") ?? {}) };
      if (name) icons[space] = SETS[this.set].prefix + name;
      else delete icons[space];
      setShared("xh.spaceIcons", icons);
    }
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme();
    const set = SETS[this.set];
    const names = this.matches();
    const current = (shared("xh.spaceIcons") ?? {})[this.space?.name];
    const shown = names.slice(0, MAX);
    const dir = shared("xh.iconDir");
    const cell = (n) => {
      const on = set.prefix + n === current;
      return h_flex().id(`i-${n}`).size(CELL).flex_none().rounded(4).items_center().justify_center()
        .text_color(on ? t.accent : t.foreground)
        .when(on, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_hover((hovered, cx) => { if (hovered) this.hover = n; else if (this.hover === n) this.hover = null; cx.notify(); })
        .on_click(() => this.pick(n))
        .child(svg(iconPath(dir, set.prefix + n)).size(set.size));
    };
    const tab = (key) => div().id(`set-${key}`).px(8).py(3).rounded(4)
      .text_color(key === this.set ? t.foreground : t.muted)
      .when(key === this.set, el => el.bg(t.selected))
      .when(key !== this.set, el => el.hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => this.choose(key, cx))
      .child(SETS[key].label);

    return v_flex().size_full().bg(t.popover).text_size(12).text_color(t.foreground)
      .child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
        .child(div().id("letter").px(8).py(3).rounded(4).flex_none().text_color(t.muted)
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.pick(null)).child("Use letter")))
      .child(h_flex().h(34).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border)
        .children(Object.keys(SETS).map(tab)))
      .child(dir
        ? div().id("icons").flex_1().min_h(0).px(8).py(6).overflow_y_scrollbar()
          .children(Array.from({ length: Math.ceil(shown.length / COLS) }, (_, r) =>
            h_flex().h(CELL).children(shown.slice(r * COLS, r * COLS + COLS).map(cell))))
        : v_flex().flex_1().items_center().justify_center().gap(4).text_color(t.muted)
          .child("Unpacking icons…")
          .child(div().text_size(11).text_color(t.dim).child("The spaces sidebar does this once per version.")))
      .child(h_flex().h(28).flex_none().px(12).items_center().justify_between().border_t(1).border_color(t.border)
        .text_size(11).text_color(t.dim)
        .child(div().truncate().child(this.hover ?? (names.length > MAX ? `${MAX} of ${names.length} - type to search` : `${names.length} icons`)))
        .child(div().flex_none().child(this.space ? `Space: ${this.space.name}` : "")));
  }
}
