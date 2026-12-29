// The review panel's rendered markdown: marked's block tokens as panel elements, styled from the theme.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings } from "herdr";
import { langOf, tokenizeLine } from "./highlight.js";
import { chunks, columnLengths, columnWidths, listGap, parseSteps, pieces, plain, runs } from "./mdmodel.js";

// Heading sizes as multiples of the body size.
const SIZES = [0, 1.6, 1.35, 1.15, 1.04, 1, 0.96];
const HEADING_COLORS = [null, "accent", "ansi6", "ansi2", "ansi3", "ansi4", "muted"];
// The body font's rough advance per px of size, for sizing table columns.
const CHAR = 0.62, CELL_PAD = 22, CELL_MAX = 420;
const ALIGN = { right: (e) => e.justify_end(), center: (e) => e.justify_center() };
const TEXT_ALIGN = { right: (e) => e.text_right(), center: (e) => e.text_center() };
const aligned = (e, styles, align) => (styles[align] ? styles[align](e) : e);
const nerd = (glyph, size) => div().font_family("Symbols Nerd Font").text_size(size).child(glyph);

// XH: Herdr kills a JS run that takes too long (a render survives 40ms, not 80ms), without an error. So a doc is parsed
// in runs of about RUN ms (parseInRuns), and drawn as several views of a few KB each (MarkdownParts).
const RUN = 10;
const PAD_Y = 16, GAP = 12;
// Longer code blocks draw without highlighting: 100 highlighted lines take ~27ms of a render, plain ones under 1ms.
const HIGHLIGHT_MAX = 100;
const pause = (cx) => new Promise((done) => cx.timer.after(0, done));

/** The tokens of `text` in chunks, for MarkdownParts, or null once live() says the result is no longer wanted. */
export async function parseInRuns(text, cx, live) {
  const steps = parseSteps(text);
  for (;;) {
    await pause(cx);
    if (!live()) return null;
    const until = Date.now() + RUN;
    do {
      const { done, value } = steps.next();
      if (done) return chunks(value);
    } while (Date.now() < until);
  }
}

/**
 * One doc drawn as a column of MarkdownViews, one per chunk. The host calls set() outside render, since a render can't
 * update a child, and puts elements() in its render.
 */
export class MarkdownParts {
  constructor() { this.views = []; this.sent = null; }

  /**
   * Shows `list` (from parseInRuns; null while loading) with MarkdownView's other props. Views update one per tick, and
   * a newer call takes over. The old parts stay up until replaced, so a reload keeps the scroll spot.
   */
  set(cx, list, props) {
    const same = (k) => typeof props[k] === "function" || this.sent.props[k] === props[k];
    if (this.sent && this.sent.list === list && Object.keys(props).every(same)) return;
    const sent = this.sent = { list, props };
    if (!list) { this.trim(cx, 0); return; }
    cx.spawn(async (cx) => {
      for (let i = 0; i < list.length; i++) {
        if (this.sent !== sent) return;
        this.views[i] ??= cx.new(MarkdownView, {});
        this.views[i].set_props({ ...props, tokens: list[i] });
        cx.notify();
        await pause(cx);
      }
      if (this.sent === sent) this.trim(cx, list.length);
    });
  }

  // Drops the views past the first n. They go after the next render, which no longer shows them.
  trim(cx, n) {
    const extra = this.views.splice(n);
    if (!extra.length) return;
    cx.notify();
    cx.timer.after(100, () => extra.forEach((v) => v.release()));
  }

  /** Drops every view, for a doc that is gone. */
  release(cx) { this.sent = null; this.trim(cx, 0); }

  /** The parts, overlapped so that the padding between two of them looks like the gap between blocks (or list items). */
  elements() {
    const list = this.sent?.list;
    if (!list) return [div().p(12).text_color(theme().dim).child("Loading…")];
    return this.views.map((view, i) => div().id(`md-part-${i}`).when(i > 0, (e) => e.mt((list[i]?.[0]?.gap ?? GAP) - 2 * PAD_Y)).child(view));
  }
}

/**
 * Parsed markdown (props.tokens, from mdmodel's parse; null while loading) laid out props.width px wide. Also takes
 * props.token(tk), a highlighted code token, and props.onLink(href, cx).
 */
export class MarkdownView extends View {
  init(props) { this.props = props ?? {}; }

  update(props) { this.props = props ?? {}; }

  render() {
    const { tokens, width, token, onLink, fontSize = 13, textFont, codeFont, lineHeight = 1.46 } = this.props, t = theme();
    if (!tokens) return div().p(12).text_color(t.dim).child("Loading…");
    const ctx = { t, codeFont: codeFont ?? settings().font_family ?? "JetBrains Mono", fs: fontSize, token, onLink };
    return div().px(24).py(PAD_Y).when(Boolean(textFont), (e) => e.font_family(textFont)).line_height(lineHeight)
      .child(v_flex().gap(GAP).text_size(fontSize).children(new Renderer(ctx).blocks(tokens, width)));
  }
}

class Renderer {
  constructor(ctx) { this.ctx = ctx; this.t = ctx.t; this.n = 0; }

  // Clickable and scrolling elements need ids; one per element, in render order.
  id(kind) { return `md-${kind}-${this.n++}`; }

  blocks(tokens, width) { return tokens.map((tk) => this.block(tk, width)).filter(Boolean); }

  block(tk, width) {
    const t = this.t;
    switch (tk.type) {
      case "heading":
        return div().mt(tk.depth <= 2 ? 8 : 4).text_size(SIZES[tk.depth] * this.ctx.fs).font_weight(700).text_color(t[HEADING_COLORS[tk.depth]])
          .when(tk.depth <= 2, (e) => e.pb(5).border_b(1).border_color(t.border))
          .child(this.inline(tk.tokens));
      case "paragraph": return this.inline(tk.tokens);
      case "text": return this.inline(tk.tokens ?? [tk]);
      case "list": return this.list(tk, width);
      case "blockquote":
        return h_flex().items_stretch().gap(12).text_color(t.muted)
          .child(div().w(3).flex_none().rounded(2).bg(t.border))
          .child(v_flex().flex_1().min_w(0).gap(8).children(this.blocks(tk.tokens, width - 15)));
      case "code": return this.code(tk);
      case "frontmatter": return this.frontmatter(tk);
      case "table": return this.table(tk, width);
      case "hr": return div().h(1).my(4).bg(t.border);
      case "html": return div().font_family(this.ctx.codeFont).text_size(this.ctx.fs - 1).text_color(t.dim).child(tk.text.trimEnd());
      case "space": case "def": case "checkbox": return null;
      default: return tk.tokens ? this.inline(tk.tokens) : div().child(tk.raw ?? "");
    }
  }

  // Plain text wraps as one element; mixed styles go word by word in a wrapping row, the API having no styled spans.
  inline(tokens, align) {
    const list = runs(tokens);
    if (plain(list)) return aligned(div().min_w(0), TEXT_ALIGN, align).child(list.map((r) => r.text).join(""));
    return aligned(h_flex().min_w(0).flex_wrap(), ALIGN, align)
      .children(pieces(list).map((p) => (p.br ? div().w_full() : this.piece(p))));
  }

  piece(p) {
    const t = this.t, text = p.code ? p.text.trimEnd() : p.text;
    let e = div().whitespace_nowrap().child(p.image ? `▣ ${text}` : text);
    if (p.bold) e = e.font_weight(700);
    if (p.italic) e = e.italic();
    if (p.del) e = e.line_through().text_color(t.dim);
    if (p.code) e = e.font_family(this.ctx.codeFont).text_size(this.ctx.fs - 1).px(4).rounded(3).bg(t.raised).when(text !== p.text, (s) => s.mr(4));
    if (p.href) e = e.id(this.id("a")).text_color(t.accent).cursor_pointer().hover((s) => s.underline()).on_click((_e, cx) => this.ctx.onLink(p.href, cx));
    return e;
  }

  list(tk, width) {
    const t = this.t, start = Number(tk.start) || 1;
    const marker = (item, i) => {
      if (item.task) return nerd(item.checked ? "\u{f0132}" : "\u{f0131}", 14).text_color(item.checked ? t.accent : t.dim);
      return div().text_color(t.dim).child(tk.ordered ? `${start + i}.` : "•");
    };
    return v_flex().gap(listGap(tk)).children(tk.items.map((item, i) => h_flex().items_start().gap(6)
      .child(h_flex().w(tk.ordered ? 24 : 16).flex_none().justify_end().child(marker(item, i)))
      .child(v_flex().flex_1().min_w(0).gap(6).children(this.blocks(item.tokens, width - 30)))));
  }

  // Frontmatter fields as a quiet key/value box.
  frontmatter(tk) {
    const t = this.t;
    return v_flex().px(12).py(8).gap(4).rounded(6).border(1).border_color(t.border).bg(t.surface).text_size(this.ctx.fs - 2)
      .children(tk.fields.map((f) => h_flex().items_start().gap(12)
        .child(div().flex_none().w(96).truncate().font_family(this.ctx.codeFont).text_color(t.dim).child(f.key))
        .child(div().flex_1().min_w(0).text_color(t.muted).child(f.value || " "))));
  }

  code(tk) {
    const t = this.t, source = tk.text.split("\n");
    const lang = tk.lang && source.length <= HIGHLIGHT_MAX ? langOf(`x.${tk.lang.split(/\s/)[0]}`) : null;
    let state = null;
    const lines = source.map((line) => {
      if (!lang) return div().whitespace_nowrap().child(line || " ");
      const r = tokenizeLine(line || " ", lang, state);
      state = r.state;
      return h_flex().whitespace_nowrap().children(r.tokens.map((x) => this.ctx.token(x)));
    });
    return div().relative().rounded(6).bg(t.raised).font_family(this.ctx.codeFont).text_size(this.ctx.fs - 1)
      // Both axes, though only x overflows: an x-only area turns a vertical wheel into a horizontal scroll.
      .child(div().id(this.id("code")).overflow_scroll().px(12).py(10).child(v_flex().children(lines)))
      .when(Boolean(tk.lang), (e) => e.child(div().absolute().top(4).right(8).text_size(this.ctx.fs - 2.5).text_color(t.dim).child(tk.lang)));
  }

  // A long table comes as pieces (see chunks): only the first has the header, and their frames join up.
  table(tk, width) {
    const t = this.t, { from = 0, last = true } = tk, whole = from === 0 && last;
    const natural = (tk.lens ?? columnLengths(tk)).map((n) => Math.min(CELL_MAX, n * CHAR * this.ctx.fs + CELL_PAD));
    const widths = columnWidths(natural, width);
    const row = (cells, head) => h_flex().items_stretch().children(cells.map((cell, c) => div().w(widths[c]).flex_none().px(10).py(5)
      .when(c > 0, (e) => e.border_l(1).border_color(t.border)).when(head, (e) => e.font_weight(700))
      .child(this.inline(cell.tokens, tk.align[c]))));
    return div().id(this.id("table")).overflow_scroll().child(v_flex().flex_none().border_color(t.border)
      .map((e) => (whole ? e.rounded(6).border(1) : e.border_l(1).border_r(1).border_t(from ? 0 : 1).border_b(last ? 1 : 0).rounded_t(from ? 0 : 6).rounded_b(last ? 6 : 0)))
      .when(from === 0, (e) => e.child(row(tk.header, true).bg(t.raised).border_b(1).border_color(t.border)))
      .children(tk.rows.map((r, j) => {
        const i = from + j;
        return row(r, false).when(i > 0, (e) => e.border_t(1).border_color(t.border)).when(i % 2 === 1, (e) => e.bg(t.raised + "66"));
      })));
  }
}
