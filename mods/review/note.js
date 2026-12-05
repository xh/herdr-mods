// The review panel's comment popovers, the review mod opened with { note: true }. Props: key (repo), then draft (a new
// comment's anchor) or id (one to edit) for the composer, or file for that file's menu (send or delete its comments).
// Enter saves, Esc cancels.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, settings, window } from "herdr";

const all = () => shared("review.comments") ?? {};

export default class Note extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    if (p.file) { this.handle.focus(); return; }
    this.existing = p.id ? (all()[p.key] ?? []).find((c) => c.id === p.id) : null;
    // XH: the state needs its own row count. Without one it thinks it is one row tall while the layout draws it
    // taller, and the line being typed ends up clipped.
    this.input = TextareaState.new({ value: this.existing?.text ?? "", placeholder: "Leave a comment", rows: 3 });
    this.input.set_auto_grow(3, 8);
    // Cmd+Enter on macOS, Ctrl+Enter elsewhere (submit's secondary) saves and sends this one comment to the agent.
    // Enter saves, Ctrl+Enter (secondary) saves and sends, Shift+Enter is a new line.
    this.input.on("submit", (e) => { if (e?.secondary) this.save(true); else if (!e?.shift) this.save(false); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  save(send) {
    const p = props(), text = this.input.value().trim(), list = all()[p.key] ?? [];
    if (!text) return;
    const id = this.existing ? p.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const next = this.existing ? list.map((c) => (c.id === id ? { ...c, text } : c)) : [...list, { ...p.draft, id, text }];
    setShared("review.comments", { ...all(), [p.key]: next });
    // The panel sends: it has the agent and hc.
    if (send) setShared("review.sendRequest", { key: p.key, ids: [id], at: Date.now() });
    closeOverlay(p.overlay);
  }

  remove() {
    const p = props();
    setShared("review.comments", { ...all(), [p.key]: (all()[p.key] ?? []).filter((c) => c.id !== p.id) });
    closeOverlay(p.overlay);
  }

  fileMenu(t, p) {
    const n = (all()[p.key] ?? []).filter((c) => c.file === p.file).length, noun = `${n} comment${n === 1 ? "" : "s"}`;
    const item = (id, label, color, action) => h_flex().id(id).h(28).px(9).items_center().rounded(6).cursor_pointer().text_color(color)
      .hover((s) => s.bg(t.selected)).on_click(() => { action(); closeOverlay(p.overlay); }).child(label);
    return v_flex().id("review-note").track_focus(this.handle).size_full().p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .child(item("rn-send-file", `Send ${noun}`, t.foreground, () => setShared("review.sendRequest", { key: p.key, file: p.file, at: Date.now() })))
      .child(item("rn-delete-file", `Delete ${noun}`, t.blocked,
        () => setShared("review.comments", { ...all(), [p.key]: (all()[p.key] ?? []).filter((c) => c.file !== p.file) })));
  }

  render() {
    const t = theme(), p = props() ?? {}, c = this.existing ?? p.draft ?? {};
    if (p.file) return this.fileMenu(t, p);
    return v_flex().id("review-note").track_focus(this.handle).size_full().p(12).gap(8).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(`${c.file?.split("/").pop()}:${c.line}${c.side === "old" ? " (removed)" : ""}`)))
      .when(Boolean(c.code), (e) => e.child(div().px(8).py(4).rounded(5).bg(t.background).text_color(t.muted).text_size(11.5)
        .font_family(settings().font_family ?? "JetBrains Mono").truncate().child(c.code.trim())))
      // XH: padding and border sit on a wrapper, so the textarea's own bounds are exactly its rows.
      .child(div().id("rn-field").px(10).py(6).rounded(7).border_1().border_color(t.accent).bg(t.background).cursor_text()
        .on_click(() => this.input.focus())
        .child(Textarea.new(this.input).w_full().text_size(12.8)))
      .child(h_flex().items_start().gap(6)
        .when(Boolean(this.existing), (e) => e.child(this.button("rn-delete", "Delete", null, { wash: t.ansi1, icon: "mods/review/trash.svg" }, t, () => this.remove())))
        .child(div().flex_1())
        .child(this.button("rn-cancel", "Cancel", "Esc", { fg: t.foreground }, t, () => closeOverlay(p.overlay)))
        .child(this.button("rn-save", this.existing ? "Update" : "Save", "Enter", { fg: t.foreground, border: t.border }, t, () => this.save(false)))
        .child(this.button("rn-send", "Send", window()?.platform === "macos" ? "Cmd+Enter" : "Ctrl+Enter", { wash: t.accent, icon: "mods/review/send.svg" }, t, () => this.save(true))));
  }

  // A button with the key that does the same under it (a blank line when none, so the row stays aligned).
  // XH: wash is a color for the tinted primary style from xh-servers (accent for Send, red for Delete).
  button(id, label, key, { fg, bg, border, icon, wash }, t, action) {
    if (wash) { fg = wash; bg = wash + "26"; border = wash + "59"; }
    return v_flex().flex_none().items_center().gap(3)
      .child(h_flex().id(id).h(26).px(9).gap(6).items_center().rounded(6).text_size(11.5).font_semibold().cursor_pointer()
        .text_color(fg).when(Boolean(bg), (e) => e.bg(bg)).when(Boolean(border), (e) => e.border_1().border_color(border))
        .hover((s) => s.bg(wash ? wash + "40" : t.hover))
        .on_click(action)
        .when(Boolean(icon), (e) => e.child(svg(icon).size(12))).child(label))
      .child(div().h(13).text_size(10).text_color(t.dim).child(key ?? ""));
  }
}
