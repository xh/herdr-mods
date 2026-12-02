// Pick a space's group in xh-spaces. Opened by xh-menu's Group… as a dialog with props { space }.
// A group is kept by repo name (else space name), so a repo's worktrees and its spaces on every machine follow
// one pick. This only sets shared "xh.spaceGroups": xh-spaces saves it to user/xh-spaces/space-groups.json.
// Type to filter or to name a new group (it goes last). ↑/↓ move, Enter sets, Esc closes.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, spaces, shared, setShared } from "herdr";

const file = () => shared("xh.spaceGroups") ?? { groups: [], repos: {} };

export default class XhGroupPicker extends View {
  init(_props, cx) {
    const space = spaces().find((s) => s.id === props()?.space);
    this.repo = (shared("xh.spaceRepos") ?? {})[space?.id]?.repo ?? space?.name ?? null;
    this.query = "";
    this.at = 0;
    this.input = InputState.new({ placeholder: "Filter, or name a new group" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value().trim(); this.at = 0; cx.notify(); });
    this.input.on("submit", () => { const c = this.choices()[this.at]; if (c) this.pick(c.group); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.input.focus();
  }

  // Matching groups, then a new one named by the filter, then No group (only while not filtering).
  choices() {
    const q = this.query.toLowerCase(), groups = file().groups;
    const list = groups.filter((g) => g.toLowerCase().includes(q)).map((g) => ({ group: g, label: g }));
    if (q && !groups.some((g) => g.toLowerCase() === q)) list.push({ group: this.query, label: `New group "${this.query}"`, quiet: true });
    if (!q) list.push({ group: null, label: "No group", quiet: true });
    return list;
  }

  pick(group) {
    closeOverlay(props()?.overlay);
    if (!this.repo) return;
    const f = file();
    const repos = { ...f.repos };
    if (group) repos[this.repo] = group;
    else delete repos[this.repo];
    setShared("xh.spaceGroups", { groups: group && !f.groups.includes(group) ? [...f.groups, group] : f.groups, repos });
  }

  onKey(e, cx) {
    const n = this.choices().length;
    if (e.key === "escape") return closeOverlay(props()?.overlay);
    if (e.key === "down" && n) this.at = (this.at + 1) % n;
    else if (e.key === "up" && n) this.at = (this.at + n - 1) % n;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    const t = theme();
    const list = this.choices();
    this.at = Math.min(this.at, Math.max(0, list.length - 1));
    const current = file().repos[this.repo] ?? null;
    return v_flex().id("group-picker").track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx))
      .size_full().p(16).gap(10).bg(t.popover).text_size(13)
      .child(div().truncate().font_semibold().text_color(t.foreground).child(`Group for ${this.repo ?? "this space"}`))
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(t.accent).bg(t.background).text_color(t.foreground))
      .child(v_flex().id("group-list").flex_1().min_h(0).overflow_y_scroll().children(list.map((c, i) =>
        h_flex().id(`group-${i}`).h(28).flex_none().px(10).gap(8).items_center().rounded(6).cursor_pointer()
          .when(i === this.at, (el) => el.bg(t.selected))
          .when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
          .on_click(() => this.pick(c.group))
          .child(div().flex_1().min_w(0).truncate().text_color(c.quiet ? t.muted : t.foreground).child(c.label))
          .when(c.group === current, (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("current"))))))
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child("↑↓ choose · ↵ set · esc close"));
  }
}
