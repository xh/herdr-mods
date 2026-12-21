// New space on another machine: a typed folder, since the system folder picker only browses this computer.
// Opened by xh-spaces' newSpace with props { machine }. As you type, it lists the folders inside the last complete
// part of the path, filtered by the part being typed. Up and Down choose, Tab or a click fills one in, Enter opens
// the chosen folder (or the typed path when none is chosen), Esc cancels.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { run, props, closeOverlay, theme, exec } from "herdr";
import { splitPath, matchFolders, LIST, parseList } from "./folders.js";

// Expands a leading ~ and checks the folder on that machine; prints its absolute path.
const RESOLVE = 'p="$1"; case "$p" in "~"|"~/"*) p="$HOME${p#\\~}";; esac; cd "$p" 2>/dev/null && pwd -P';
const SHOWN = 200;

export default class SpaceFolder extends View {
  init(_props, cx) {
    this.dirs = new Map(); // typed folder -> { state: "loading" | "ok" | "missing", names }
    this.at = -1; // the chosen row, -1: none
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ value: "~/" });
    this.input.on("change", (_e, cx) => { this.error = null; this.typed(cx); });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.focused = true;
    this.input.on("focus", (_e, cx) => { this.focused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.focused = false; cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
    this.typed(cx);
  }

  // The folder being listed and the part being typed, with that folder's listing.
  target() {
    const { dir, rest } = splitPath(this.input.value().trim());
    return { dir, rest, listing: this.dirs.get(dir) };
  }

  matches() {
    const { rest, listing } = this.target();
    return listing?.names ? matchFolders(listing.names, rest).slice(0, SHOWN) : [];
  }

  // After each edit: the first match is chosen once something is typed after the last slash, so "~/ho" + Enter
  // opens ~/hoist. With nothing typed there, no row is chosen and Enter opens the typed folder itself.
  typed(cx) {
    this.at = this.target().rest && this.matches().length ? 0 : -1;
    this.scroll.scroll_to_item(0);
    this.list(cx);
    cx.notify();
  }

  // Lists each folder once while the dialog is open, so typing stays fast.
  list(cx) {
    const { dir } = this.target();
    if (this.dirs.has(dir)) return;
    this.dirs.set(dir, { state: "loading" });
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", LIST, "sh", dir], { on: props()?.machine, timeout: 15000 }).catch(() => null);
      this.dirs.set(dir, r?.code === 0 ? { state: "ok", names: parseList(r.stdout) } : { state: "missing" });
      if (this.target().dir === dir) this.typed(cx);
    });
  }

  // Tab or a click: the folder goes into the input with a trailing slash, which lists its subfolders.
  fill(name, cx) {
    const value = `${this.target().dir}${name}/`;
    this.input.set_value(value);
    this.input.set_selected_range({ start: value.length, end: value.length });
    this.input.focus();
    this.error = null;
    this.typed(cx);
  }

  submit(cx) {
    const { machine, overlay } = props(), chosen = this.matches()[this.at];
    const path = chosen ? `${this.target().dir}${chosen}` : this.input.value().trim();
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

  key(e, cx) {
    const n = this.matches().length;
    if (e.key === "escape") { closeOverlay(props()?.overlay); return cx.stop_propagation(); }
    if (e.key === "tab" && n) { this.fill(this.matches()[Math.max(this.at, 0)], cx); return cx.stop_propagation(); }
    if (e.key === "down" && n) this.at = Math.min(this.at + 1, n - 1);
    else if (e.key === "up" && n) this.at = Math.max(this.at - 1, -1);
    else return;
    if (this.at >= 0) this.scroll.scroll_to_item(this.at);
    cx.stop_propagation();
    cx.notify();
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
    const t = theme(), p = props() ?? {}, { rest, listing } = this.target(), rows = this.matches();
    const note = !listing || listing.state === "loading" ? "Listing…" : listing.state === "missing" ? "No folder at this path."
      : rows.length ? null : rest ? "No matching folders." : "No folders here.";
    const row = (name, i) => div().id(`sf-row-${i}`).h(24).px(10).flex().items_center().rounded(4).cursor_pointer()
      .text_color(i === this.at ? t.foreground : t.muted).when(i === this.at, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => this.fill(name, cx))
      .child(div().truncate().child(`${name}/`));
    const list = v_flex().id("sf-list").size_full().overflow_y_scroll().track_scroll(this.scroll).p(4).children(rows.map(row))
      .when(Boolean(note), el => el.child(div().px(10).py(4).text_color(t.dim).child(note)));
    return v_flex().id("space-folder").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(16).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(14).font_semibold().child(`New space on ${p.machine}`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(11.5).text_color(t.dim).child("Folder on that machine (~ is its home)"))
      .child(Input.new(this.input).h(32).px(10).rounded(4).border_1().border_color(this.focused ? t.accent : t.input)
        .bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(div().relative().flex_1().min_h(0).rounded(4).border_1().border_color(t.border).bg(t.background).text_size(12.5)
        .child(list).child(Scrollbar.vertical("sf-list").absolute().inset_0()))
      .when(Boolean(this.error), el => el.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("↑↓ choose · tab fill in · ↵ open"))
        .child(this.button(t, "sf-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(this.button(t, "sf-open", this.busy ? "Checking…" : "Open", true, (cx) => this.submit(cx))));
  }
}
