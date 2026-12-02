// New space on another machine: a typed folder, since the system folder picker only browses this computer.
// Opened by xh-spaces' newSpace with props { machine }. Enter opens the space, Esc cancels.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, exec } from "herdr";

// Expands a leading ~ and checks the folder on that machine; prints its absolute path.
const RESOLVE = 'p="$1"; case "$p" in "~"|"~/"*) p="$HOME${p#\\~}";; esac; cd "$p" 2>/dev/null && pwd -P';

export default class SpaceFolder extends View {
  init(_props, cx) {
    this.input = InputState.new({ value: "~/" });
    this.input.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.focused = true;
    this.input.on("focus", (_e, cx) => { this.focused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.focused = false; cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  submit(cx) {
    const { machine, overlay } = props(), path = this.input.value().trim();
    if (!path || this.busy) return;
    this.busy = true; cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", RESOLVE, "sh", path], { on: machine, timeout: 15000 }).catch((e) => ({ code: 1, stdout: "", stderr: String(e.message ?? e) }));
      this.busy = false;
      const folder = r.code === 0 ? r.stdout.trim() : "";
      if (!folder) { this.error = r.stderr.trim() || `No folder ${path} on ${machine}`; cx.notify(); return; }
      closeOverlay(overlay);
      run("space.new", { folder, machine });
    });
  }

  // XH button style (see xh-servers): tinted wash, never a solid accent fill.
  button(t, id, label, primary, onClick) {
    return div().id(id).h(22).px(8).flex().items_center().rounded(4).text_size(11.5).cursor_pointer()
      .when(primary, el => el.bg(t.accent + "26").border(1).border_color(t.accent + "59").text_color(t.accent).hover(s => s.bg(t.accent + "40")))
      .when(!primary, el => el.border(1).border_color(t.border).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => onClick(cx))
      .child(label);
  }

  render() {
    const t = theme(), p = props() ?? {};
    return v_flex().id("space-folder").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(16).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(14).font_semibold().child(`New space on ${p.machine}`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(11.5).text_color(t.dim).child("Folder on that machine (~ is its home)"))
      .child(Input.new(this.input).h(32).px(10).rounded(4).border_1().border_color(this.focused ? t.accent : t.input)
        .bg(t.background).text_size(12.5).text_color(t.foreground))
      .when(Boolean(this.error), el => el.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(h_flex().pt(4).gap(6).justify_end()
        .child(this.button(t, "sf-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(this.button(t, "sf-open", this.busy ? "Checking…" : "Open", true, (cx) => this.submit(cx))));
  }
}
