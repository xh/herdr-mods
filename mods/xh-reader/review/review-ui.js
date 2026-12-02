// Review UI pieces: gutter, comment box, cards, review panel, agent list.
// Stateless builders. The host owns state and passes callbacks. Nothing here knows about markdown.
import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea } from "gpui-base";

export const MONO = "Geist Mono";
// Comment text uses the proportional Geist: Geist Mono draws ### as a ligature that overlaps the text before it.
export const TEXT = "Geist";
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const range = (c) => (c.start === c.end ? `L${c.start}` : `L${c.start}-${c.end}`);
const stop = (fn) => (e, cx) => { cx.stop_propagation(); fn(e, cx); };

export const agentLabel = (a) => `${a.program?.name ?? a.app ?? "Agent"} · ${a.address}`;

export function button(t, id, label, onClick, { primary = false, disabled = false, tip = null } = {}) {
  let el = div().id(id).flex_none().px(8).h(22).flex().items_center().rounded(4).text_size(11.5);
  if (disabled) el = el.text_color(t.dim).opacity(0.6);
  // Tinted accent, as in xh-servers: readable where white on full accent is not.
  else if (primary) el = el.bg(t.accent + "26").border_1().border_color(t.accent + "59").text_color(t.accent).cursor_pointer()
    .hover((s) => s.bg(t.accent + "40"))
    .on_click(stop((_e, cx) => onClick(cx)));
  else el = el.text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(stop((_e, cx) => onClick(cx)));
  if (tip) el = el.tooltip(tip);
  return el.child(label);
}

// The left margin of one line: a marker slot (dot when commented, + on hover) and the line number.
// The + inherits the gutter's text color, clear until hovered, so hovering needs no re-render.
export function gutter(t, { id, line, width, marked, hasComment, onMark }) {
  const marker = hasComment
    ? div().w(12).flex_none().text_color(t.accent).child("●")
    : div().w(12).flex_none().font_semibold().child("+");
  return h_flex().id(id).flex_none().w(width).pr(10).gap(4).items_start().cursor_pointer()
    .font_family(MONO).text_size(12).text_color("#00000000").hover((s) => s.text_color(t.accent))
    .on_click(stop((e, cx) => onMark(line, e.modifiers.shift, cx)))
    .child(marker)
    .child(div().flex_1().flex().justify_end().text_color(marked ? t.foreground : t.dim).child(String(line)));
}

export function commentBox(t, { id, textarea, editing, canSend, sendTip, onCancel, onAdd, onSend, onSave }) {
  const send = button(t, `${id}-send`, "Send now", onSend, { primary: true, disabled: !canSend, tip: canSend ? null : sendTip });
  const actions = editing
    ? [button(t, `${id}-cancel`, "Cancel", onCancel), button(t, `${id}-save`, "Save", onSave), send]
    : [button(t, `${id}-cancel`, "Cancel", onCancel), button(t, `${id}-add`, "Add to review", onAdd), send];
  return v_flex().id(id).gap(6).p(8).my(4).rounded(4).border_1().border_color(t.accent).bg(t.surface)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    // Cmd-enter sends, before the textarea treats it as a plain submit.
    .on_key_down((e, cx) => {
      if (e.key === "enter" && e.modifiers.platform) { cx.stop_propagation(); if (canSend) onSend(cx); }
    })
    // Padding and border sit on a wrapper, so the textarea's own bounds are exactly its rows and the line being
    // typed is never clipped.
    .child(div().id(`${id}-field`).w_full().px(8).py(6).rounded(4).border_1().border_color(t.border).bg(t.background).cursor_text()
      .on_click(() => textarea.focus())
      .child(Textarea.new(textarea).w_full().text_color(t.foreground).font_family(TEXT).text_size(13.5)))
    .child(h_flex().gap(6).items_center()
      .child(div().flex_1().text_size(11).text_color(t.dim).child(`${editing ? "↵ save" : "↵ add"} · ⌘↵ send`))
      .children(actions));
}

export function commentCard(t, { c, onEdit, onDelete }) {
  return v_flex().id(`card-${c.id}`).gap(4).px(10).py(6).my(4).rounded(4).border_1().border_color(t.border).bg(t.surface)
    .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
      .child(div().flex_1().child(`${range(c)} · staged`))
      .when(c.outdated, (el) => el.child(div().px(5).rounded(3).bg(t.blocked).text_color(t.background).child("outdated")))
      .child(button(t, `card-${c.id}-edit`, "Edit", onEdit))
      .child(button(t, `card-${c.id}-del`, "Delete", onDelete)))
    .child(div().font_family(TEXT).text_size(13.5).text_color(t.foreground).child(c.text));
}

// Staged comments grouped by file, with send and discard.
export function reviewPanel(t, { comments, confirmDiscard, canSend, sendTip, onJump, onSend, onDiscard }) {
  const files = [...new Set(comments.map((c) => c.file))];
  // A scroll area fills its max height, so scroll only when the list is long.
  return v_flex().id("rv-panel").flex_none().when(comments.length > 8, (el) => el.h(260).overflow_y_scrollbar()).gap(2).px(12).py(8)
    .border_b(1).border_color(t.border).bg(t.chrome).text_size(12)
    .children(files.map((f) => v_flex().gap(1)
      .child(div().pt(4).text_color(t.dim).font_semibold().child(base(f)))
      .children(comments.filter((c) => c.file === f).map((c) =>
        h_flex().id(`rv-${c.id}`).gap(8).px(6).py(2).rounded(3).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click(stop((_e, cx) => onJump(c, cx)))
          .child(div().flex_none().w(64).font_family(MONO).text_color(c.outdated ? t.blocked : t.muted).child(range(c)))
          .child(div().flex_1().min_w(0).truncate().font_family(TEXT).text_color(t.foreground).child(c.text.split("\n")[0]))))))
    .child(h_flex().pt(6).gap(6).justify_end()
      .child(button(t, "rv-discard", confirmDiscard ? "Really discard all?" : "Discard all", onDiscard))
      .child(button(t, "rv-send", `Send review (${comments.length})`, onSend, { primary: true, disabled: !canSend, tip: canSend ? null : sendTip })));
}

export function targetList(t, { agents, current, onPick }) {
  return v_flex().id("rv-targets").flex_none().gap(1).px(12).py(8).border_b(1).border_color(t.border).bg(t.chrome).text_size(12)
    .child(div().pb(2).text_color(t.dim).child(agents.length ? "Send comments to" : "No agents in this space"))
    .children(agents.map((a) => h_flex().id(`rv-t-${a.address}`).gap(8).px(6).py(2).rounded(3).cursor_pointer()
      .when(a.address === current, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(stop((_e, cx) => onPick(a.address, cx)))
      .child(div().flex_none().text_color(t.foreground).child(agentLabel(a)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(a.tab_name || a.title))));
}
