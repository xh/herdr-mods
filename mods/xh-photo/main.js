import { View, div, image } from "gpui-kit";
import { exec, appHome, home, props, theme, watchFolder } from "herdr";
import * as fs from "fs/promises";

// A photo that cover-fills its block: scaled to fill, centered, edges cropped.
// Photos come from a folder outside this repo: props.folder in the layout, default ~/Pictures/Herdr.
// They rotate once a day, in name order. Drop an image file on the block to add it to the folder
// and show it for the rest of today. Right-click to delete the shown photo from the folder.
// Double-click to show the next photo for the rest of today.
// XH: the pick is day number mod count, so machines sharing a folder (iCloud Drive) show the same photo.
// XH: image() only loads from the app home, so today's pick is resized into user/xh-photo/cache/ and shown from
// there. Not the mod folder: it may be a link out of the app home, where fs refuses to write.
const DEFAULT_FOLDER = "~/Pictures/Herdr";
const CACHE = "user/xh-photo/cache";
const EXTS = ["jpg", "jpeg", "png", "webp", "gif", "heic"];
const MAX_PX = 1600;
const RETRY_MS = 30 * 1000;

const isImage = f => !f.startsWith(".") && EXTS.includes(f.split(".").pop().toLowerCase());
const today = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); };
const expand = p => p === "~" ? home() : p.startsWith("~/") ? `${home()}${p.slice(1)}` : p;
const slug = s => s.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-").toLowerCase() || "photo";

export default class XhPhoto extends View {
  init(_props, cx) {
    this.folder = expand(props()?.folder || DEFAULT_FOLDER);
    this.photo = null; // { path, w, h }
    this.name = null; // the shown file in the folder
    this.confirm = false; // the remove bar is open
    this.size = null;
    this.day = today();
    this.load(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        // Rejects while the folder is missing: retry on the day timer instead of spinning.
        if (!(await watchFolder(this.folder).then(() => true, () => false))) return;
        this.load(cx);
      }
    });
    // Data timer: only acts when the date rolls over.
    cx.timer.every(10 * 60 * 1000, (cx) => {
      if (today() !== this.day) { this.day = today(); this.load(cx); }
    });
  }

  // XH: exec, not fs.readdir, which can't read outside the app home. Null when the listing fails.
  async list() {
    const r = await exec("ls", ["-1", this.folder]).catch(() => null);
    return r?.code === 0 ? r.stdout.split("\n").filter(Boolean) : null;
  }

  // XH: an exec can fail for a moment, e.g. at app start when many mods exec at once.
  // Try again soon, rather than show nothing until the folder changes or the day rolls over.
  retry(cx) {
    if (this.retrying) return;
    this.retrying = true;
    cx.timer.after(RETRY_MS, (cx) => { this.retrying = false; this.load(cx); });
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const listed = await this.list();
      if (!listed) return this.retry(cx);
      const files = listed.filter(isImage).sort();
      if (!files.length) { this.photo = this.name = null; cx.notify(); return; }
      let pin = null;
      try { pin = JSON.parse(localStorage.getItem("pin") ?? "null"); } catch {}
      const name = pin?.day === this.day && files.includes(pin.name) ? pin.name : files[this.day % files.length];
      const out = `${CACHE}/${this.day}-${slug(name)}.jpg`, abs = `${appHome()}/${out}`;
      if (this.photo?.path !== out) {
        await fs.mkdir(`${appHome()}/${CACHE}`, { recursive: true }).catch(() => {});
        const old = (await fs.readdir(`${appHome()}/${CACHE}`).catch(() => [])).filter(f => `${CACHE}/${f}` !== out);
        if (old.length) await exec("rm", ["-f", ...old.map(f => `${appHome()}/${CACHE}/${f}`)]).catch(() => {});
        await exec("sips", ["-Z", String(MAX_PX), "-s", "format", "jpeg", `${this.folder}/${name}`, "--out", abs], { timeout: 60000 }).catch(() => null);
      }
      const r = await exec("sips", ["-g", "pixelWidth", "-g", "pixelHeight", abs]).catch(() => null);
      const w = Number(r?.stdout.match(/pixelWidth: (\d+)/)?.[1]), h = Number(r?.stdout.match(/pixelHeight: (\d+)/)?.[1]);
      this.photo = w && h ? { path: out, w, h } : null;
      this.name = this.photo ? name : null;
      if (!this.photo) this.retry(cx);
      cx.notify();
    });
  }

  drop(paths, cx) {
    const src = paths.find(isImage);
    if (!src) return;
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", this.folder]).catch(() => {});
      const taken = (await this.list()) ?? [];
      const ext = src.split(".").pop().toLowerCase(), base = slug(src.split("/").pop());
      let name = `${base}.${ext}`;
      for (let i = 2; taken.includes(name); i++) name = `${base}-${i}.${ext}`;
      const ok = await exec("cp", [src, `${this.folder}/${name}`]).then((r) => r.code === 0, () => false);
      if (!ok) return;
      localStorage.setItem("pin", JSON.stringify({ day: this.day, name }));
      this.load(cx);
    });
  }

  // Pins the photo after the shown one, in name order, for the rest of today.
  next(cx) {
    cx.spawn(async (cx) => {
      const files = ((await this.list()) ?? []).filter(isImage).sort();
      if (files.length < 2) return;
      const name = files[(files.indexOf(this.name) + 1) % files.length];
      localStorage.setItem("pin", JSON.stringify({ day: this.day, name }));
      this.load(cx);
    });
  }

  // Deletes the shown photo from the folder; the rotation moves on to the next one.
  remove(cx) {
    const name = this.name;
    this.confirm = false;
    if (!name) return cx.notify();
    cx.spawn(async (cx) => {
      await exec("rm", ["-f", `${this.folder}/${name}`]).catch(() => {});
      localStorage.removeItem("pin");
      this.load(cx);
    });
  }

  button(t, id, label, onClick, primary) {
    return div().id(id).h(22).px(8).flex().items_center().rounded(4).text_size(11.5).cursor_pointer()
      .when(primary, el => el.bg(t.accent + "26").border(1).border_color(t.accent + "59").text_color(t.accent).hover(s => s.bg(t.accent + "40")))
      .when(!primary, el => el.bg(t.chrome).border(1).border_color(t.border).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(label);
  }

  render() {
    const t = theme();
    const root = div().id("root").size_full().relative().overflow_hidden().border_t(1).border_color(t.border)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_drop((e, cx) => this.drop(e.paths, cx))
      .on_mouse_down("right", (_e, cx) => { if (this.name) { this.confirm = true; cx.notify(); } })
      .on_click((e, cx) => {
        if (this.confirm) { this.confirm = false; cx.notify(); }
        else if (e.click_count === 2) this.next(cx);
      });
    const p = this.photo, s = this.size;
    if (!p) {
      return root.flex().flex_col().items_center().justify_center().gap(4).p(10).text_size(11).text_color(t.dim)
        .child("Drop photos here")
        .child(div().text_size(10).truncate().child(this.folder.replace(home(), "~")));
    }
    if (!s) return root;
    // Cover: the larger scale fills both sides; center the overflow.
    const k = Math.max(s.width / p.w, s.height / p.h);
    const w = p.w * k, h = p.h * k;
    return root.child(image(p.path).absolute().w(w).h(h).left((s.width - w) / 2).top((s.height - h) / 2))
      .when(this.confirm, el => el.child(div().absolute().left(0).right(0).bottom(0).p(8).flex().items_center().gap(6)
        .bg(t.chrome + "e6").border_t(1).border_color(t.border)
        .child(div().flex_1().truncate().text_size(11).text_color(t.foreground).child(`Delete ${this.name}?`))
        .child(this.button(t, "cancel", "Cancel", cx => { this.confirm = false; cx.notify(); }))
        .child(this.button(t, "delete", "Delete", cx => this.remove(cx), true))));
  }
}
