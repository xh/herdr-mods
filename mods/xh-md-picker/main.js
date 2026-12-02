// Markdown picker: lists the current space's .md files, fuzzy filter. A full path (/ or ~/) lists the markdown files
// directly in that folder instead (not recursive), filtered by what follows the last slash. Enter opens the file in
// the tab's reader as a new doc tab, or splits a new xh-reader to the right.
// Opened by cmd-shift-m (mod.open:xh-md-picker), as a dialog.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, run, props, closeOverlay, theme, setShared } from "herdr";
import { rankFiles, splitPath, joinPath } from "./rank.js";

const SHOWN = 200;

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return { folder: pane?.cwd || f?.cwd || space?.folder || null, on: space?.machine ?? null, pane: f?.pane ?? null };
}

async function listFiles(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on }).catch(() => null);
  if (top?.code === 0 && top.stdout.trim()) {
    const root = top.stdout.trim();
    const r = await exec("git", ["ls-files", "-co", "--exclude-standard", "-z", "--", "*.md", "*.markdown"], { cwd: root, on });
    if (r.code !== 0) throw new Error(r.stderr || "git ls-files failed");
    return { root, files: [...new Set(r.stdout.split("\0").filter(Boolean))] };
  }
  throw new Error("Not in a git repository.");
}

// XH: a filter starting with / or ~/ is a path, in or out of git. Quotes from a paste are dropped.
function pathOf(query) {
  const q = query.trim().replace(/^(['"])(.*)\1$/, "$2");
  return q.startsWith("/") || q.startsWith("~/") ? q : null;
}

// One folder, not recursive, on the space's machine (~ is its own $HOME). Prints the folder, then "f name" per
// markdown file and "d name" per subfolder. Subfolders let "~/a/b" (no trailing slash) list b when b is a folder.
const LIST = `p="$1"; case "$p" in "~") p="$HOME";; "~/"*) p="$HOME/\${p#"~/"}";; esac
cd "$p" 2>/dev/null || exit 1; printf '%s\\n' "$PWD"
for f in * .*; do case "$f" in .|..) continue;; esac
  if [ -d "$f" ]; then printf 'd %s\\n' "$f"
  elif [ -f "$f" ]; then case "$f" in *.[mM][dD]|*.[mM][aA][rR][kK][dD][oO][wW][nN]) printf 'f %s\\n' "$f";; esac; fi
done`;

async function listDir(dir, on) {
  const r = await exec("sh", ["-c", LIST, "sh", dir], { on, timeout: 5000 }).catch(() => null);
  if (r?.code !== 0) return { state: "missing" };
  const [root, ...lines] = r.stdout.split("\n").filter(Boolean);
  const of = (k) => lines.filter((l) => l.startsWith(k)).map((l) => l.slice(2));
  return { state: "ok", root, files: of("f "), subdirs: of("d ") };
}

export default class MdPicker extends View {
  init(_props, cx) {
    this.loc = location();
    this.query = "";
    this.at = 0;
    this.files = null; // null: loading
    this.error = null;
    this.dirs = new Map(); // path mode: typed folder -> {state: "loading" | "ok" | "missing", root, files, subdirs}
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "filter markdown" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value(); this.at = 0; this.scroll.scroll_to_item(0);
      this.checkPath(cx);
      cx.notify();
    });
    this.input.on("submit", () => {
      const rel = this.rows()[this.at];
      if (rel) this.openFile(joinPath(this.source().root, rel));
    });
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.input.focus();
    cx.spawn(async (cx) => {
      try {
        if (!this.loc.folder) throw new Error("No folder for this space.");
        const { root, files } = await listFiles(this.loc.folder, this.loc.on);
        this.root = root;
        this.files = files;
      } catch (e) { this.error = String(e?.message ?? e); this.files = []; }
      cx.notify();
      cx.timer.after(50, () => this.input.focus());
    });
  }

  // What the list shows: the repo's files, or in path mode the typed folder's.
  source() {
    const t = this.pathTarget();
    if (t) return { root: t.listing?.root, files: t.listing?.files ?? null, query: t.rest, path: t };
    return { root: this.root, files: this.files, query: this.query, path: null };
  }

  rows() {
    const s = this.source();
    return s.files ? rankFiles(s.files, s.query) : [];
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  // Path mode: the folder to list and the filter for its files. "~/a/b" lists b when b is a subfolder of a.
  pathTarget() {
    const path = pathOf(this.query);
    if (!path) return null;
    let { dir, rest } = splitPath(path);
    if (rest && this.dirs.get(dir)?.subdirs?.includes(rest)) { dir = `${path}/`; rest = ""; }
    return { dir, rest, listing: this.dirs.get(dir) };
  }

  // Lists the target folder once per session of the dialog. A finished listing can change the target, so check again.
  checkPath(cx) {
    const t = this.pathTarget();
    if (!t || t.listing) return;
    this.dirs.set(t.dir, { state: "loading" });
    cx.spawn(async (cx) => {
      this.dirs.set(t.dir, await listDir(t.dir, this.loc.on));
      this.checkPath(cx);
      cx.notify();
    });
  }

  // A reader already in this tab gets the file as a new doc tab (shared "xh-reader.open"),
  // preferring the focused one. Otherwise a new reader splits right.
  openFile(file) {
    if (!file) return;
    this.close();
    const tab = focused()?.tab;
    const readers = panes().filter((p) => p.mod === "xh-reader" && p.tab === tab);
    const reader = readers.find((p) => p.pane === this.loc.pane) ?? readers[0];
    if (reader) {
      setShared("xh-reader.open", { id: `${Date.now()}-${Math.random()}`, at: Date.now(), pane: reader.pane, tab, file });
      run("pane.focus", { pane: reader.pane });
      return;
    }
    run("pane.split", { direction: "right", ...(this.loc.pane ? { pane: this.loc.pane } : {}), mod: "xh-reader", props: { file, on: this.loc.on } });
  }

  key(e, cx) {
    const n = Math.min(this.rows().length, SHOWN);
    if (e.key === "escape") return this.close();
    if (e.key === "down" && n) this.at = (this.at + 1) % n;
    else if (e.key === "up" && n) this.at = (this.at + n - 1) % n;
    else return;
    this.scroll.scroll_to_item(this.at);
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    const t = theme();
    const src = this.source(), path = src.path;
    const all = this.rows(), rows = all.slice(0, SHOWN);
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const name = path ? path.dir : this.root ? this.root.split("/").pop() : "";
    const total = src.files?.length ?? 0;
    const count = src.files === null ? "" : all.length === total ? `${total} files` : `${all.length}/${total} files`;
    const row = (rel, i) => {
      const slash = rel.lastIndexOf("/");
      const on = i === this.at;
      // One line, in path order: the folder (which tells the many READMEs apart) muted, the file name bright.
      // The folder truncates first so the file name always shows.
      return h_flex().id(`md-${rel}`).h(28).flex_none().px(10).items_center().rounded(6).cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => this.openFile(joinPath(src.root, rel)))
        .when(slash > 0, (el) => el.child(div().min_w(0).truncate().text_color(t.muted).child(rel.slice(0, slash + 1))))
        .child(div().flex_none().text_color(t.foreground).child(rel.slice(slash + 1)));
    };
    const missing = path?.listing?.state === "missing";
    const error = path ? (missing ? "No folder at this path." : null) : this.error;
    const note = error ?? (src.files === null ? "Loading…" : total === 0 ? `No markdown files ${path ? "in this folder" : "here"}.`
      : all.length === 0 ? "No matching files." : null);
    const list = v_flex().id("md-list").size_full().overflow_y_scroll().track_scroll(this.scroll).children(rows.map(row))
      .when(Boolean(note), (el) => el.child(div().p(10).text_color(error ? t.blocked : t.dim).child(note)));
    return v_flex().id("md-picker").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(16).gap(10).bg(t.popover).text_size(13)
      .child(h_flex().gap(8).child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(name ? `Markdown in ${name}` : "Markdown"))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(count)))
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(t.accent).bg(t.background).text_color(t.foreground))
      .child(div().relative().flex_1().min_h(0).child(list).child(Scrollbar.vertical("md-list").absolute().inset_0()))
      .child(h_flex().justify_end().text_size(11).text_color(t.dim)
        .child(all.length > SHOWN ? `showing ${SHOWN} of ${all.length} · ` : "")
        .child(path ? "↑↓ choose · ↵ open · esc close" : "/ or ~/ for a folder · ↑↓ choose · ↵ open · esc close"));
  }
}
