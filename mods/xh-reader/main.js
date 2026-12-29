// A reader pane: markdown docs in tabs, each rendered or as source, reloaded when it changes.
// In Source mode, lines can be commented and the comments sent to an agent (see review/).
// Opened by xh-md-picker with pane.split {mod: "xh-reader", props: {file, on}}. When the tab
// already has a reader, the picker hands it the file through shared OPEN_KEY instead.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, ScrollHandle, Slider, SliderState, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";
import { props, theme, run, exec, home, notify, agents, panes, spaces, focused, shared, setShared, readTextFile, watchFolder } from "herdr";
import { resolveLink } from "./links.js";
import { splitLines, makeComment, reanchor, formatMessage } from "./review/review.js";
import { MONO, agentLabel, button, gutter, commentBox, commentCard, reviewPanel, targetList } from "./review/review-ui.js";
// XH: md/ is a verbatim copy of the review mod's renderer (markdown.js, mdmodel.js, highlight.js, vendor/marked).
import { MarkdownView } from "./md/markdown.js";
import { chunks, parseSteps } from "./md/mdmodel.js";

const MAX = 1000000;
// Proportional body text, so inline code and code blocks (monospace) stand out. Geist ships with Herdr.
const BODY_FONT = "Geist";
const BODY_SIZE = 15;
// MarkdownView pads its content 24px left and right, inside the reader's own 8px.
const MD_PAD = 64;
// It also pads 16px above and below, and leaves 12px between blocks. Stacked parts of one doc overlap to match.
const MD_JOIN = 12 - 16 * 2;
// XH: Herdr kills a JS run that takes too long (a render at about 50ms), without an error. So a doc is parsed in
// runs of about this many ms, and rendered in parts.
const SLICE = 10;
// Source mode also draws in parts, each its own view. More lines than PART_LINES * PART_MAX make bigger parts, not more.
const PART_LINES = 10, PART_MAX = 150;
// Source lines to redraw per tick.
const TICK_LINES = 100;
const pause = (cx) => new Promise((done) => cx.timer.after(0, done));
// A highlighted code-block token, colored like the review panel's.
const codeToken = (tk, t) => {
  const el = div().flex_none().child(tk.text);
  if (tk.kind === "comment") return el.text_color(t.dim).italic();
  if (tk.kind === "heading") return el.text_color(t.ansi4).font_weight(700);
  const color = { string: t.ansi2, number: t.ansi3, keyword: t.ansi5, key: t.ansi4 }[tk.kind];
  return color ? el.text_color(color) : el;
};
const MODE_KEY = "xh-reader.mode";
const STORE_KEY = "xh-reader.comments";
const TAB_KEY = "xh-reader.tab";
// Open docs, kept in the copy's localStorage so a reload keeps them: {cur, docs: [{file, history, mode}]}.
const DOCS_KEY = "xh-reader.docs";
// A request from xh-md-picker to open a doc in an existing reader: {pane, file}.
const OPEN_KEY = "xh-reader.open";
// Each tab's reader doc, for the xh-pane header: {[tab]: {file, on}}.
const TITLES_KEY = "xh-reader.titles";
// Rendered text width, shared by every reader: {fit, px}. Fit fills the pane.
const WIDTH_KEY = "xh-reader.width";
const WIDTH = { min: 480, max: 1400, step: 20, initial: 760 };
// Slider detents: one per px step, plus Fit window as the last one.
const FIT_DETENT = (WIDTH.max - WIDTH.min) / WIDTH.step + 1;
const DETENT = 100 / FIT_DETENT;
const fromSlider = (v) => {
  const i = Math.round(v / DETENT);
  return i >= FIT_DETENT ? { fit: true } : { fit: false, px: WIDTH.min + i * WIDTH.step };
};
const toSlider = ({ fit, px }) => (fit ? 100 : ((px - WIDTH.min) / WIDTH.step) * DETENT);
// hc send waits up to 60s for a half-typed draft in the agent. Allow for that.
const SEND_TIMEOUT = 120000;
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^#{1,6}\s/;
// Geist Mono draws some symbol runs (###, ->, ==) as ligatures that spill into the gutter.
// A zero-width non-joiner between symbols keeps each one in its own cell. Display only.
// XH: ASCII punctuation only (not "_"). A wider class splits emoji surrogate pairs and the render fails.
const noLigatures = (s) => s.replace(/([!-\/:-@\[-^`{-~])(?=[!-\/:-@\[-^`{-~])/g, "$1\u200C");
const dirname = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
const basename = (p) => p.slice(p.lastIndexOf("/") + 1);

// Which lines are in a code fence, the fence lines included.
const fencedLines = (lines) => {
  let on = false;
  return lines.map((l) => {
    if (FENCE.test(l)) { on = !on; return true; }
    return on;
  });
};

// Some lines of the source view. props.rows() builds them.
class SourcePart extends View {
  init(props) { this.props = props; }
  update(props) { this.props = props; }
  render() { return v_flex().w_full().children(this.props.rows()); }
}

export default class Reader extends View {
  init(_props, cx) {
    this.on = props()?.on ?? null;
    // file -> {text, lines, fenced, parsed, chunks, views, source}: switching docs shows the last text at once.
    // `parsed` is the text that `chunks` came from. `views` holds one MarkdownView per chunk.
    // `source` holds the source view's parts: {view, key}.
    // Rendered markdown is in child views, so this reader's frequent renders don't rebuild it.
    // Their props change outside render only (syncMd): a render can't update a child.
    this.cache = new Map();
    this.mdWidth = null;
    this.restoreDocs(props()?.file ?? null);
    this.comments = this.restore();
    this.mark = null;       // {file, anchor, start, end}: lines picked for a new comment
    this.editing = null;    // id of the staged comment being edited
    this.panel = null;      // "review" | "targets"
    this.confirmDiscard = false;
    this.target = null;     // agent address picked by hand
    this.jumpTo = null;     // id of the comment to scroll to once the file is shown
    this.sending = false;
    this.tab = this.ownTab();
    this.box = TextareaState.new({ placeholder: "Leave a comment", rows: 2 });
    this.box.set_auto_grow(2, 12);
    // A drag shows its width live in this reader. Release saves it for all readers.
    // Moving the slider turns Fit window off.
    this.dragWidth = null;
    // XH: Herdr 0.1.16 ignores SliderState's max and panics the whole app on a min above 100.
    // So the slider keeps its default 0..100 range and maps to detents here.
    this.slider = SliderState.new({ step: DETENT });
    this.slider.set_value(toSlider(this.width()));
    this.slider.on("change", (v, cx) => { this.dragWidth = { ...this.width(), ...fromSlider(v) }; cx.notify(); });
    this.slider.on("release", (v, cx) => { this.dragWidth = null; this.setWidth(fromSlider(v)); cx.notify(); });
    // Enter adds (or saves), shift-enter breaks the line, cmd-enter sends now.
    this.box.on("submit", (e, cx) => {
      if (e.shift) return; // the textarea inserts the line break itself
      if (e.secondary) this.sendNow(cx);
      else if (this.editing) this.saveEdit(cx);
      else this.addToReview(cx);
    });
    this.open(this.doc.file, cx);
    // Remote files can't be watched: poll them.
    if (this.on) cx.timer.every(5000, (cx) => this.load(cx));
  }

  // ---- File loading ----

  open(file, cx) {
    const cached = this.cache.get(file);
    this.file = file;
    this.publishTitle();
    this.text = cached?.text ?? null;
    this.lines = cached?.lines ?? [];
    this.error = file ? null : "No file given.";
    this.token = {};
    if (this.mark && this.mark.file !== file) this.resetBox();
    this.syncMd(cx);
    if (!file) return;
    this.load(cx);
    if (!this.on) this.watch(cx);
  }

  load(cx) {
    const file = this.file, token = this.token;
    if (!file) return;
    cx.spawn(async (cx) => {
      let text = null, error = null;
      try {
        text = await readTextFile(file, { on: this.on });
        if (text === null) error = `File not found: ${file}`;
        else if (text.length > MAX) text = text.slice(0, MAX) + "\n\n*File cut at 1,000,000 characters.*";
      } catch (e) { error = `Cannot read ${file}: ${e}`; }
      if (token !== this.token) return;
      if (text === this.text && error === this.error && (error || this.cache.get(file)?.parsed === text)) return;
      const run = this.loadRun = {};
      this.text = error ? null : text;
      this.lines = error ? [] : splitLines(text);
      this.error = error;
      if (error) this.forget(file, cx);
      else {
        const doc = this.cache.get(file) ?? { chunks: null, views: [], source: [] };
        this.cache.set(file, Object.assign(doc, { text: this.text, lines: this.lines, fenced: fencedLines(this.lines), parsed: null }));
        this.reanchorFile(file, this.lines);
        this.reanchorMark(file, this.lines);
        // Source mode can show now. Parsing a long doc takes a moment.
        cx.notify();
        const tokens = await this.parseSliced(text, cx, () => token === this.token && run === this.loadRun);
        if (!tokens) return;
        Object.assign(doc, { parsed: text, chunks: chunks(tokens) });
        this.syncMd(cx);
      }
      cx.notify();
    });
  }

  // The markdown tokens of `text`, or null once live() says the result is no longer wanted.
  async parseSliced(text, cx, live) {
    const steps = parseSteps(text);
    for (;;) {
      await pause(cx);
      if (!live()) return null;
      const until = Date.now() + SLICE;
      do {
        const { done, value } = steps.next();
        if (done) return value;
      } while (Date.now() < until);
    }
  }

  // Drops a doc's cached text and views. The views go after the next render, which no longer shows them.
  forget(file, cx) {
    const doc = this.cache.get(file);
    if (!doc) return;
    this.cache.delete(file);
    doc.synced = null; // stops a syncMd still adding views
    cx.timer.after(100, () => [...doc.views, ...doc.source.map((p) => p.view)].forEach((v) => v.release()));
  }

  watch(cx) {
    const file = this.file, dir = dirname(file), token = this.token;
    cx.spawn(async (cx) => {
      while (token === this.token) {
        let changed;
        try { changed = await watchFolder(dir); }
        catch { return; }
        if (token !== this.token) return;
        if (changed.some((p) => p === file || p === dir)) this.load(cx);
      }
    });
  }

  follow(url, cx) {
    const link = resolveLink(this.file, url);
    if (link.kind === "web") exec("open", [link.url]).catch(() => null);
    else if (link.kind === "md") this.go(link.path, cx);
  }

  // The pane header (xh-pane) shows this doc's name and folder. Drops tabs that are gone.
  publishTitle() {
    if (!this.tab || !this.file) return;
    const titles = shared(TITLES_KEY) ?? {};
    if (titles[this.tab]?.file === this.file) return;
    const live = new Set(spaces().flatMap((s) => s.tabs.map((tb) => tb.id)));
    const next = Object.fromEntries(Object.entries(titles).filter(([id]) => live.has(id)));
    next[this.tab] = { file: this.file, on: this.on };
    setShared(TITLES_KEY, next);
  }

  // A link moves within the current doc, like a browser tab, with its own back history.
  go(file, cx) {
    if (file === this.file) return;
    this.history.push(this.file);
    this.navigate(file, cx);
  }

  back(cx) {
    const prev = this.history.pop();
    if (!prev) return;
    this.navigate(prev, cx);
  }

  // A new file in this doc starts at the top: fresh scroll handles.
  navigate(file, cx) {
    Object.assign(this.doc, { file, mdScroll: ScrollHandle.new(), srcScroll: ScrollHandle.new() });
    this.saveDocs();
    this.open(file, cx);
    cx.notify();
  }

  setMode(mode) {
    this.mode = mode;
    setShared(MODE_KEY, mode);
    this.saveDocs();
  }

  // Hands the current doc's parsed markdown and the measured width to its markdown views, one per tick.
  // A newer call for the same doc takes over. On a reload the old parts stay up until replaced, so the
  // scroll spot holds.
  syncMd(cx) {
    const doc = this.cache.get(this.file);
    if (!doc?.chunks) return;
    const list = doc.chunks, width = Math.max(200, (this.mdWidth ?? 760) - MD_PAD);
    if (doc.synced?.list === list && doc.synced.width === width) return;
    const sync = doc.synced = { list, width };
    cx.spawn(async (cx) => {
      for (let i = 0; i < list.length; i++) {
        if (doc.synced !== sync) return;
        doc.views[i] ??= cx.new(MarkdownView, {});
        doc.views[i].set_props({
          tokens: list[i], width, fontSize: BODY_SIZE, textFont: BODY_FONT,
          token: (tk) => codeToken(tk, theme()), onLink: (href, cx) => this.follow(href, cx),
        });
        cx.notify();
        await pause(cx);
      }
      if (doc.synced !== sync) return;
      const extra = doc.views.splice(list.length);
      if (!extra.length) return;
      cx.notify();
      cx.timer.after(100, () => extra.forEach((v) => v.release()));
    });
  }

  // ---- Docs (the reader's own tabs) ----

  // Each doc keeps its file, link history, mode and scroll spots. Scroll handles hold the offset,
  // so switching back to a doc lands where it was.
  newDoc(file, mode = null, history = []) {
    const m = mode ?? (shared(MODE_KEY) === "source" ? "source" : "rendered");
    return { file, history, mode: m, mdScroll: ScrollHandle.new(), srcScroll: ScrollHandle.new() };
  }

  get doc() { return this.docs[this.cur]; }
  get history() { return this.doc.history; }
  get mode() { return this.doc.mode; }
  set mode(m) { this.doc.mode = m; }
  get scroll() { return this.doc.srcScroll; }

  restoreDocs(file) {
    try {
      const s = JSON.parse(localStorage.getItem(DOCS_KEY) ?? "null");
      const docs = (s?.docs ?? []).filter((d) => typeof d?.file === "string");
      if (docs.length) {
        this.docs = docs.map((d) => this.newDoc(d.file, d.mode, Array.isArray(d.history) ? d.history : []));
        this.cur = Math.min(Math.max(0, s.cur | 0), docs.length - 1);
        return;
      }
    } catch { /* start fresh */ }
    this.docs = [this.newDoc(file)];
    this.cur = 0;
  }

  saveDocs() {
    const docs = this.docs.map(({ file, history, mode }) => ({ file, history, mode }));
    try { localStorage.setItem(DOCS_KEY, JSON.stringify({ cur: this.cur, docs })); } catch { /* not fatal */ }
  }

  openDoc(file, cx) {
    let i = this.docs.findIndex((d) => d.file === file);
    if (i < 0) {
      this.docs.push(this.newDoc(file));
      i = this.docs.length - 1;
    }
    this.switchTo(i, cx);
  }

  switchTo(i, cx) {
    if (i === this.cur && this.file === this.doc.file) return;
    this.cur = i;
    this.saveDocs();
    this.open(this.doc.file, cx);
    cx.notify();
  }

  // Closing the last doc closes the pane.
  closeDoc(i, cx) {
    if (this.docs.length === 1) {
      const pane = props()?.pane;
      if (pane) run("pane.close", { pane });
      return;
    }
    const wasCur = i === this.cur;
    this.forget(this.docs[i].file, cx);
    this.docs.splice(i, 1);
    if (i < this.cur || this.cur >= this.docs.length) this.cur -= 1;
    this.saveDocs();
    if (wasCur) this.open(this.doc.file, cx);
    cx.notify();
  }

  // xh-md-picker asks the reader in a tab to open a file. Herdr gives a mod pane no pane id in
  // props(), so match by tab: one reader per tab is the design. If a tab has two, the first to
  // act clears the request. Runs from render, so act on a timer tick.
  takeOpenRequest(cx) {
    const req = shared(OPEN_KEY);
    if (!req || this.takingOpen) return;
    const pane = props()?.pane;
    if (pane ? req.pane !== pane : req.tab !== this.tab) return;
    this.takingOpen = true;
    cx.timer.after(1, (cx) => {
      this.takingOpen = false;
      if (shared(OPEN_KEY)?.id !== req.id) return;
      setShared(OPEN_KEY, null);
      // A request left over (from before a reload) is dropped, not acted on.
      if (Date.now() - (req.at ?? 0) < 10000) this.openDoc(req.file, cx);
    });
  }

  width() {
    const w = shared(WIDTH_KEY);
    const px = Number.isFinite(w?.px) ? Math.min(WIDTH.max, Math.max(WIDTH.min, w.px)) : WIDTH.initial;
    return { fit: w?.fit === true, px };
  }

  setWidth(next) {
    setShared(WIDTH_KEY, { ...this.width(), ...next });
  }

  // The width to draw now: a drag in progress wins over the saved one.
  shownWidth() {
    return this.dragWidth ?? this.width();
  }

  // ---- Staged comments ----

  restore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]"); }
    catch { return []; }
  }

  persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.comments)); } catch { /* not fatal */ }
  }

  reanchorFile(file, lines) {
    let changed = false;
    this.comments = this.comments.map((c) => {
      if (c.file !== file) return c;
      const next = reanchor(c, lines);
      if (next !== c) changed = true;
      return next;
    });
    if (changed) this.persist();
  }

  // Keeps the lines being commented on under the box when the agent edits the file.
  reanchorMark(file, lines) {
    const m = this.mark;
    if (!m || m.file !== file || this.editing) return;
    const r = reanchor({ start: m.start, end: m.end, quote: m.quote, outdated: m.outdated ?? false }, lines);
    const shift = r.start - m.start;
    this.mark = { ...m, start: r.start, end: r.end, anchor: m.anchor + shift, outdated: r.outdated };
  }

  setMark(file, anchor, start, end) {
    this.mark = { file, anchor, start, end, quote: this.lines.slice(start - 1, end), outdated: false };
  }

  markLine(line, shift, cx) {
    if (this.editing || this.box.value().trim()) return;
    const m = this.mark;
    if (shift && m && m.file === this.file) {
      this.setMark(this.file, m.anchor, Math.min(m.anchor, line), Math.max(m.anchor, line));
    } else if (m && m.file === this.file && m.start === line && m.end === line) {
      this.mark = null;
    } else {
      this.setMark(this.file, line, line, line);
    }
    this.flushSource(cx); // the box must be drawn to take the keyboard
    if (this.mark) this.box.focus();
    cx.notify();
  }

  resetBox() {
    this.mark = null;
    this.editing = null;
    this.box.set_value("");
  }

  newComment() {
    const text = this.box.value().trim();
    const m = this.mark;
    if (!text || !m || m.file !== this.file) return null;
    const c = makeComment({ file: this.file, on: this.on, start: m.start, end: m.end, lines: this.lines, text });
    // The mark's own quote is the truth: the file may have changed under it.
    return { ...c, quote: m.quote, outdated: Boolean(m.outdated) };
  }

  addToReview(cx) {
    const c = this.newComment();
    if (!c) return;
    this.comments = [...this.comments, c];
    this.persist();
    this.resetBox();
    cx.notify();
  }

  // Sends the box's comment at once. When editing a staged one, sends it with the new text and unstages it.
  sendNow(cx) {
    if (this.sending) return;
    let c;
    if (this.editing) {
      const text = this.box.value().trim();
      const staged = this.comments.find((x) => x.id === this.editing);
      c = text && staged ? { ...staged, text } : null;
    } else c = this.newComment();
    if (!c) return;
    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      if (await this.send([c], cx)) {
        this.comments = this.comments.filter((x) => x.id !== c.id);
        this.persist();
        this.resetBox();
      }
      this.sending = false;
      cx.notify();
    });
  }

  edit(c, cx) {
    this.editing = c.id;
    this.mark = { file: c.file, anchor: c.start, start: c.start, end: c.end };
    this.box.set_value(c.text);
    this.flushSource(cx);
    this.box.focus();
    cx.notify();
  }

  saveEdit(cx) {
    const text = this.box.value().trim();
    if (!text) return;
    if (!this.comments.some((c) => c.id === this.editing)) {
      // Sent or discarded meanwhile: keep the text as a new comment rather than drop it.
      this.editing = null;
      this.addToReview(cx);
      return;
    }
    this.comments = this.comments.map((c) => (c.id === this.editing ? { ...c, text } : c));
    this.persist();
    this.resetBox();
    cx.notify();
  }

  remove(id, cx) {
    if (this.editing === id) this.resetBox();
    this.comments = this.comments.filter((c) => c.id !== id);
    this.persist();
    if (!this.comments.length && this.panel === "review") this.panel = null;
    cx.notify();
  }

  sendReview(cx) {
    const batch = this.comments;
    if (!batch.length || this.sending) return;
    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      if (await this.send(batch, cx)) {
        const sent = new Set(batch.map((c) => c.id));
        // An edit in progress went out with its old text: close it rather than orphan it.
        if (this.editing && sent.has(this.editing)) this.resetBox();
        this.comments = this.comments.filter((c) => !sent.has(c.id));
        this.persist();
        this.panel = null;
      }
      this.sending = false;
      cx.notify();
    });
  }

  discardAll(cx) {
    if (!this.confirmDiscard) { this.confirmDiscard = true; cx.notify(); return; }
    if (this.editing) this.resetBox();
    this.comments = [];
    this.persist();
    this.confirmDiscard = false;
    this.panel = null;
    cx.notify();
  }

  jump(c, cx) {
    this.setMode("source");
    this.panel = null;
    this.jumpTo = c.id;
    const open = this.docs.findIndex((d) => d.file === c.file);
    // The next render brings the source parts up to date, then scrolls (syncSource).
    if (c.file !== this.file) {
      if (open >= 0) this.switchTo(open, cx);
      else this.go(c.file, cx);
    }
    cx.notify();
  }

  // ---- Target agent and sending ----

  // The reader's tab. A hot reload re-inits hidden copies too, so the focused tab is only
  // trusted on first open. After that the copy's localStorage remembers it.
  ownTab() {
    const pane = props()?.pane;
    let tab = pane ? panes().find((p) => p.pane === pane)?.tab ?? null : null;
    try { tab = tab ?? localStorage.getItem(TAB_KEY); } catch { /* fall through */ }
    tab = tab ?? focused()?.tab ?? null;
    try { if (tab) localStorage.setItem(TAB_KEY, tab); } catch { /* not fatal */ }
    return tab;
  }

  spaceAgents() {
    const space = spaces().find((s) => s.tabs.some((tb) => tb.id === this.tab))?.id;
    return space ? agents().filter((a) => a.space === space) : [];
  }

  targetAgent() {
    const all = agents();
    if (this.target) {
      const picked = all.find((a) => a.address === this.target);
      if (picked) return picked;
    }
    return all.find((a) => a.tab === this.tab) ?? null;
  }

  // Re-reads each file so quotes and context are current, then sends. True when delivered.
  async send(comments, _cx) {
    const agent = this.targetAgent();
    if (!agent) {
      notify({ title: "No agent to send to", body: "Pick one from the reader's header.", level: "warning" });
      return false;
    }
    const linesByFile = {};
    const fresh = [];
    for (const c of comments) {
      if (!(c.file in linesByFile)) {
        try {
          const text = await readTextFile(c.file, { on: c.on });
          linesByFile[c.file] = text === null ? null : splitLines(text);
        } catch { linesByFile[c.file] = null; }
      }
      const lines = linesByFile[c.file];
      fresh.push(lines ? reanchor(c, lines) : c);
    }
    const cwd = panes().find((p) => p.pane === agent.pane)?.cwd ?? null;
    const message = formatMessage(fresh, linesByFile, cwd);
    let r;
    try { r = await exec("hc", ["send", agent.address, message], { timeout: SEND_TIMEOUT }); }
    catch (e) { r = { code: -1, stderr: String(e) }; }
    const who = agent.program?.name ?? "the agent";
    if (r.code !== 0) {
      notify({ title: `Could not send to ${who}`, body: (r.stderr || r.stdout || `hc exited ${r.code}`).trim().slice(0, 300), level: "error" });
      return false;
    }
    const n = comments.length;
    notify({ title: `Sent ${n} comment${n === 1 ? "" : "s"} to ${who}`, level: "success", timeout: 3000 });
    return true;
  }

  // ---- Rendering ----

  // ---- Source view parts ----

  // The source view's parts for a doc: first and last line, and a key of everything their rows show.
  // A part whose key changed needs a redraw.
  sourceParts(file, doc) {
    const n = doc.lines.length, size = Math.max(PART_LINES, Math.ceil(n / PART_MAX));
    const mark = this.mark?.file === file ? this.mark : null;
    const comments = this.comments.filter((c) => c.file === file);
    const canSend = Boolean(this.targetAgent());
    const at = (line) => Math.min(Math.max(line, 1), n);
    const parts = [];
    for (let from = 1; from <= n; from += size) {
      const to = Math.min(n, from + size - 1);
      const touches = (x) => at(x.start) <= to && at(x.end) >= from;
      const key = JSON.stringify([to, n, comments.filter(touches),
        mark && touches(mark) ? [mark.start, mark.end, this.editing, this.sending, canSend] : null]);
      parts.push({ from, to, key });
    }
    return parts;
  }

  staleParts(doc) {
    return this.sourceParts(this.file, doc)
      .map((p, i) => ({ ...p, i }))
      .filter(({ i, key }) => doc.source[i]?.key !== key || doc.source[i].lines !== doc.lines);
  }

  // Redraws the source parts that changed, up to TICK_LINES lines. False when none did.
  // Not for use in a render: a render can't update a child.
  flushSource(cx) {
    const file = this.file, doc = this.cache.get(file);
    if (!doc || this.mode !== "source") return false;
    const stale = this.staleParts(doc);
    let lines = 0;
    for (const { i, from, to, key } of stale) {
      if (lines && lines + to - from + 1 > TICK_LINES) break;
      lines += to - from + 1;
      const part = doc.source[i] ??= { view: cx.new(SourcePart, { rows: () => [] }) };
      Object.assign(part, { key, lines: doc.lines });
      part.view.set_props({ rows: () => this.sourceRows(file, doc, from, to) });
    }
    if (stale.length) cx.notify();
    return stale.length > 0;
  }

  // Called from render: brings the source parts up to date, a few per tick.
  syncSource(cx, doc) {
    if (this.syncingSource) return;
    const count = this.sourceParts(this.file, doc).length;
    if (!this.staleParts(doc).length && doc.source.length <= count && this.jumpTo === null) return;
    this.syncingSource = true;
    cx.timer.after(0, (cx) => cx.spawn(async (cx) => {
      while (this.flushSource(cx)) await pause(cx);
      this.syncingSource = false;
      const doc = this.cache.get(this.file);
      if (!doc || this.mode !== "source") return;
      const extra = doc.source.splice(this.sourceParts(this.file, doc).length);
      if (extra.length) {
        cx.notify();
        cx.timer.after(100, () => extra.forEach((p) => p.view.release()));
      }
      this.scrollToJump(cx);
    }));
  }

  // Scrolls to the comment in jumpTo, once its part is drawn. Scrolling goes by part, so the line lands near the top.
  // scroll_to_item scrolls only as far as needed, so a part below the view would land at the bottom.
  // Go to the end first, then back up.
  scrollToJump(cx) {
    if (this.jumpTo === null) return;
    const target = this.comments.find((c) => c.id === this.jumpTo);
    this.jumpTo = null;
    const doc = this.cache.get(this.file);
    if (!target || target.file !== this.file || !doc) return;
    const line = Math.max(1, Math.min(target.start, doc.lines.length) - 2);
    const idx = this.sourceParts(this.file, doc).findIndex((p) => p.to >= line);
    this.scroll.scroll_to_item(doc.source.length - 1);
    cx.timer.after(30, (cx) => { this.scroll.scroll_to_item(idx); cx.notify(); });
    cx.notify();
  }

  // XH: the doc's raw markdown, or in Source mode the marked lines. Rendered text can't be
  // selected (MarkdownView draws plain elements), so this is the way to copy.
  markedLines() {
    const m = this.mark;
    return this.mode === "source" && m && m.file === this.file ? this.lines.slice(m.start - 1, m.end).join("\n") : null;
  }

  copy(cx) {
    if (this.text === null) return;
    cx.write_to_clipboard(this.markedLines() ?? this.text);
    this.copied = (this.copied ?? 0) + 1;
    const mine = this.copied;
    cx.timer.after(1500, (cx) => { if (this.copied === mine) { this.copied = 0; cx.notify(); } });
    cx.notify();
  }

  header(t) {
    const agent = this.targetAgent();
    const n = this.comments.length;
    const src = this.mode === "source";
    const modeButton = div().id("rd-mode").w(26).h(22).flex_none().flex().items_center().justify_center().rounded(4)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(src ? "Source: click for rendered" : "Rendered: click for source and comments")
      .on_click((_e, cx) => { this.setMode(src ? "rendered" : "source"); cx.notify(); })
      .child(svg(`mods/xh-reader/icons/${src ? "code" : "book-open"}.svg`).size(14));
    const toggle = (name) => (cx) => { this.panel = this.panel === name ? null : name; this.confirmDiscard = false; cx.notify(); };
    const widthOpen = this.panel === "width";
    const widthButton = div().id("rd-width").w(26).h(22).flex_none().flex().items_center().justify_center().rounded(4)
      .text_color(widthOpen ? t.foreground : t.muted).when(widthOpen, (el) => el.bg(t.hover))
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Text width")
      .on_click((_e, cx) => {
        // Another reader may have changed the width since this slider last moved.
        if (!widthOpen) this.slider.set_value(toSlider(this.width()));
        toggle("width")(cx);
      })
      .child(svg("mods/xh-reader/icons/move-horizontal.svg").size(14));
    const m = this.markedLines() !== null ? this.mark : null;
    const copyButton = div().id("rd-copy").w(26).h(22).flex_none().flex().items_center().justify_center().rounded(4)
      .text_color(this.copied ? t.accent : t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(this.copied ? "Copied" : m ? `Copy line${m.start === m.end ? ` ${m.start}` : `s ${m.start}-${m.end}`}` : "Copy markdown")
      .on_click((_e, cx) => this.copy(cx))
      .child(svg(`mods/xh-reader/icons/${this.copied ? "check" : "copy"}.svg`).size(14));
    return h_flex().h(34).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).text_size(12.5)
      .when(this.history.length > 0, (el) => el.child(button(t, "rd-back", "←", (cx) => this.back(cx))))
      // The pane header (xh-pane) names the doc. With several docs, their tabs fill this row.
      .child(this.docs.length > 1 ? this.docTabs(t) : div().flex_1())
      .when(!src, (el) => el.child(widthButton))
      .when(this.text !== null, (el) => el.child(copyButton))
      .child(modeButton)
      .child(button(t, "rd-target", agent ? `→ ${agentLabel(agent)}` : "→ No agent", toggle("targets"), { tip: "Agent that receives comments" }))
      .when(n > 0, (el) => el.child(button(t, "rd-review", `Review (${n})`, toggle("review"), { primary: true })))
      .when(Boolean(this.file) && !this.on, (el) => el.child(button(t, "rd-nvim", "nvim", () =>
        run("pane.split", { direction: "down", ...(props()?.pane ? { pane: props().pane } : {}), argv: ["nvim", this.file] }))));
  }

  tilde(f) {
    const h = this.on ? null : home();
    return h && (f === h || f.startsWith(h + "/")) ? "~" + f.slice(h.length) : f;
  }

  closeX(t, id, i) {
    return div().id(id).size(16).flex_none().flex().items_center().justify_center().rounded(3)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.closeDoc(i, cx); })
      .child("×");
  }

  // The doc tabs, in the header row once a second doc opens. Click to switch, × or middle-click to close.
  // Tabs share the row and shrink, like browser tabs. When they can't all fit at TAB_MIN, the row
  // shows as many as fit (always the current one) and a "+N" chip that lists every doc.
  docTabs(t) {
    const TAB_MIN = 100, CHIP = 48;
    let shown = this.docs.map((_d, i) => i);
    if (this.tabsWidth && this.docs.length * TAB_MIN > this.tabsWidth) {
      const fit = Math.max(1, Math.floor((this.tabsWidth - CHIP) / TAB_MIN));
      shown = shown.slice(0, fit);
      if (!shown.includes(this.cur)) shown[fit - 1] = this.cur;
    }
    const hidden = this.docs.length - shown.length;
    const listOpen = this.panel === "docs";
    return h_flex().id("rd-docs").flex_1().min_w(0).h_full().items_end().overflow_hidden()
      .on_size_change((size, cx) => { this.tabsWidth = size.width; cx.notify(); })
      .children(shown.map((i) => {
        const d = this.docs[i], on = i === this.cur;
        return h_flex().id(`rd-doc-${i}`).h_full().flex_1().min_w(TAB_MIN).max_w(200).pl(10).pr(4).gap(4).items_center()
          .border_b(2).border_color(on ? t.accent : "#00000000").cursor_pointer()
          .text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
          .tooltip(this.tilde(d.file))
          .on_click((_e, cx) => this.switchTo(i, cx))
          .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.closeDoc(i, cx); })
          .child(div().min_w(0).truncate().when(on, (el) => el.font_semibold()).child(basename(d.file)))
          .child(this.closeX(t, `rd-doc-x-${i}`, i));
      }))
      .when(hidden > 0, (el) => el.child(div().id("rd-docs-more").flex_none().h(22).mb(5).ml(4).px(8).flex().items_center()
        .rounded(4).text_size(11.5).cursor_pointer()
        .text_color(listOpen ? t.foreground : t.muted).when(listOpen, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("All open docs")
        .on_click((_e, cx) => { this.panel = listOpen ? null : "docs"; cx.notify(); })
        .child(`+${hidden} ⌄`)));
  }

  // Every open doc, from the "+N" chip. Click to switch, × to close.
  docsPanel(t) {
    return v_flex().id("rd-docs-panel").flex_none().px(8).py(6).gap(1).border_b(1).border_color(t.border).bg(t.chrome).text_size(12.5)
      .when(this.docs.length > 12, (el) => el.h(320).overflow_y_scrollbar())
      .children(this.docs.map((d, i) => {
        const on = i === this.cur;
        return h_flex().id(`rd-dl-${i}`).h(24).flex_none().px(6).gap(8).items_center().rounded(3).cursor_pointer()
          .when(on, (el) => el.bg(t.accent + "2e")).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.panel = null; this.switchTo(i, cx); cx.notify(); })
          .child(div().flex_none().max_w(280).truncate().text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_semibold()).child(basename(d.file)))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(this.tilde(dirname(d.file))))
          .child(this.closeX(t, `rd-dl-x-${i}`, i));
      }));
  }


  // Source lines `from` to `to`, each followed by its comment cards and the comment box.
  sourceRows(file, doc, from, to) {
    const t = theme(), n = doc.lines.length, width = 26 + 8 * String(n).length;
    const agent = this.targetAgent();
    const m = this.mark?.file === file ? this.mark : null;
    const comments = this.comments.filter((c) => c.file === file);
    const endsAt = (x, line) => Math.min(Math.max(x.end, 1), n) === line;
    const inset = (el) => div().pl(width + 12).pr(16).child(el);
    const rows = [];
    for (let i = from; i <= Math.min(to, n); i++) {
      const text = doc.lines[i - 1], fenced = doc.fenced[i - 1];
      const marked = Boolean(m) && i >= m.start && i <= m.end;
      const heading = !fenced && HEADING.test(text);
      rows.push(h_flex().id(`ln-${i}`).w_full().pl(12).pr(16).items_start()
        .when(marked, (el) => el.bg(t.selection))
        .child(gutter(t, { id: `g-${i}`, line: i, width, marked, hasComment: comments.some((c) => i >= c.start && i <= c.end),
          onMark: (line, shift, cx) => this.markLine(line, shift, cx) }))
        .child(div().flex_1().min_w(0).font_family(MONO).text_size(13)
          .when(fenced, (el) => el.bg(t.surface).text_color(t.muted))
          .when(heading, (el) => el.font_semibold().text_color(t.foreground))
          .child(text === "" ? " " : noLigatures(text))));
      for (const c of comments) {
        if (c.id === this.editing || !endsAt(c, i)) continue;
        rows.push(inset(commentCard(t, { c, onEdit: (cx) => this.edit(c, cx), onDelete: (cx) => this.remove(c.id, cx) })));
      }
      if (m && endsAt(m, i)) {
        rows.push(inset(commentBox(t, {
          id: "rv-box", textarea: this.box, editing: Boolean(this.editing),
          canSend: Boolean(agent) && !this.sending, sendTip: this.sending ? "Sending…" : "No agent to send to",
          onCancel: (cx) => { this.resetBox(); cx.notify(); },
          onAdd: (cx) => this.addToReview(cx), onSend: (cx) => this.sendNow(cx), onSave: (cx) => this.saveEdit(cx),
        })));
      }
    }
    return rows;
  }

  sourceView(cx, doc) {
    this.syncSource(cx, doc);
    return div().id(`rd-src-${this.file}`).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).py(12)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && (this.mark || this.editing)) { this.resetBox(); cx.notify(); }
      })
      .children(doc.source.map((p, i) => div().id(`src-part-${i}`).w_full().child(p.view)));
  }

  // Width slider and readout. The rightmost detent is Fit window. Rendered mode only.
  widthPanel(t) {
    const { fit, px } = this.shownWidth();
    const s = this.slider;
    const slider = Slider.new(s).flex_1().max_w(320).child(
      SliderTrack.new(s).flex().items_center().h(20).w_full().cursor_pointer().child(
        SliderIndicator.new(s).relative().w_full().h(4).rounded(2).bg(t.border)
          .range_style((el) => el.rounded(2).bg(t.accent))
          .child(SliderThumb.new(s).size(12).rounded(6).bg(t.accent).ml(-6))));
    return h_flex().id("rd-width-panel").flex_none().gap(14).px(12).py(6).items_center()
      .border_b(1).border_color(t.border).bg(t.chrome).text_size(12)
      .child(div().flex_none().text_color(t.muted).child("Text width"))
      .child(slider)
      .child(div().flex_none().w(52).font_family("Geist Mono").text_color(t.muted).child(fit ? "Fit" : `${px}px`));
  }

  render(cx) {
    this.takeOpenRequest(cx);
    const t = theme();
    const panel = this.panel === "docs" && this.docs.length > 1
      ? this.docsPanel(t)
      : this.panel === "width" && this.mode !== "source"
      ? this.widthPanel(t)
      : this.panel === "review" && this.comments.length
      ? reviewPanel(t, {
          comments: this.comments, confirmDiscard: this.confirmDiscard,
          canSend: Boolean(this.targetAgent()) && !this.sending, sendTip: this.sending ? "Sending…" : "No agent to send to",
          onJump: (c, cx) => this.jump(c, cx), onSend: (cx) => this.sendReview(cx), onDiscard: (cx) => this.discardAll(cx),
        })
      : this.panel === "targets"
        ? targetList(t, {
            agents: this.spaceAgents(), current: this.targetAgent()?.address,
            onPick: (address, cx) => { this.target = address; this.panel = null; cx.notify(); },
          })
        : null;
    let body;
    const doc = this.cache.get(this.file);
    if (this.text === null || !doc) {
      body = div().flex_1().p(24).text_color(t.dim).child(this.error ?? "Loading…");
    } else if (this.mode === "source") {
      body = this.sourceView(cx, doc);
    } else {
      const { fit, px } = this.shownWidth();
      const parts = doc.views;
      body = div().id(`rd-scroll-${this.file}`).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.doc.mdScroll)
        .child(v_flex().id("rd-md").w_full().when(!fit, (el) => el.max_w(px)).mx_auto().px(8).py(8)
          .on_size_change((size, cx) => { this.mdWidth = size.width; this.syncMd(cx); })
          .children(doc.chunks
            ? parts.map((view, i) => div().id(`md-part-${i}`).when(i > 0, (el) => el.mt(MD_JOIN)).child(view))
            : [div().p(24).text_color(t.dim).child("Loading…")]));
    }
    return v_flex().id("reader").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .child(this.header(t))
      .when(Boolean(panel), (el) => el.child(panel))
      .child(body);
  }
}
