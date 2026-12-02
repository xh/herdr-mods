// A font picker for a review setting, the review mod opened with { fonts: <shared key> }: Match Herdr, or any font on
// this machine (each drawn in itself, at most 80 matches shown).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, fonts } from "herdr";

export default class FontPicker extends View {
  init() {
    this.all = [...fonts()].sort((a, b) => a.localeCompare(b));
    this.search = InputState.new({ placeholder: "Search fonts" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.search.focus();
  }

  pick(value) {
    setShared(props().fonts, value);
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme(), current = shared(props().fonts) ?? "auto", query = this.search.value().trim().toLowerCase();
    const matches = this.all.filter((f) => f.toLowerCase().includes(query)).slice(0, 80);
    const row = (id, label, value, family) => div().id(id).flex_none().h(26).px(8).flex().items_center().rounded(4).cursor_pointer()
      .text_size(12.5).when(Boolean(family), (e) => e.font_family(family)).when(current === value, (e) => e.bg(t.selected))
      .hover((s) => s.bg(t.hover)).on_click(() => this.pick(value)).child(label);
    return v_flex().id("review-fonts").w_full().p(6).gap(6).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .child(h_flex().child(Input.new(this.search).flex_1().h(28).text_size(12)))
      // A popup is only as tall as its content: the list sets its own height.
      .child(v_flex().id("review-font-list").h(280).overflow_y_scrollbar()
        .when(!query, (e) => e.child(row("font-auto", "Match Herdr", "auto")))
        .when(!matches.length, (e) => e.child(div().px(8).py(4).text_size(12).text_color(t.dim).child("No matching fonts")))
        .children(matches.map((f) => row(`font-${f}`, f, f, f))));
  }
}
