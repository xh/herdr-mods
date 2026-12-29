// Markdown for the review panel's rendered view: marked's tokens, flattened into what the renderer lays out.

import { marked } from "./vendor/marked.esm.js";

// XH: Herdr's JS engine retries a failed "^" pattern at every later position, so each block rule that doesn't match
// scans the rest of the doc. On a long doc that takes many seconds. Sticky patterns fail at once and match the same
// text. marked never resets lastIndex, hence the wrapper.
function anchored(re) {
  const sticky = new RegExp(re.source, re.flags + "y");
  const at0 = (fn) => (s) => { sticky.lastIndex = 0; return sticky[fn](s); };
  return { exec: at0("exec"), test: at0("test") };
}
const blockRules = marked.Lexer.rules.block.gfm;
for (const [name, re] of Object.entries(blockRules)) {
  if (re instanceof RegExp && re.source.startsWith("^") && !/[gmy]/.test(re.flags)) blockRules[name] = anchored(re);
}

/**
 * Block tokens of `text`, GitHub-flavored. YAML frontmatter comes first as a {type: "frontmatter", fields} token:
 * marked has no support for it and would read it as text under a setext heading.
 */
export function parse(text) {
  const steps = parseSteps(text);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/**
 * parse() as a generator that yields between short steps and returns the tokens. Herdr kills a JS run that takes too
 * long, so a caller with a long doc pauses between steps.
 */
export function* parseSteps(text) {
  const { fields, body } = splitFrontmatter(text);
  const lexer = new marked.Lexer({ gfm: true });
  // The two passes of marked's own lex(): blocks first, so inline text can use link definitions from anywhere.
  let open = "";
  for (const part of sections(body.replace(/\r\n|\r/g, "\n"))) {
    lexer.blockTokens(open + part, lexer.tokens);
    open = takeOpenBlock(lexer.tokens);
    yield;
  }
  if (open) lexer.blockTokens(open, lexer.tokens);
  for (const { src, tokens } of lexer.inlineQueue) {
    lexer.inlineTokens(src, tokens);
    yield;
  }
  return fields?.length ? [{ type: "frontmatter", fields }, ...lexer.tokens] : lexer.tokens;
}

/** Text cut before headings that follow a blank line, into parts of at least `min` characters (the last may be shorter). */
export function sections(text, min = 3000) {
  const out = [];
  let start = 0;
  for (const m of text.matchAll(/\n[ \t]*\n(?=#{1,6}[ \t])/g)) {
    const at = m.index + m[0].length;
    if (at - start < min) continue;
    out.push(text.slice(start, at));
    start = at;
  }
  out.push(text.slice(start));
  return out;
}

// The last block's source when it runs on past a cut, taken off `tokens` to be read again with the next section.
// Only a code fence or an HTML block can hold a blank line and then a heading: marked says if this one does.
function takeOpenBlock(tokens) {
  let i = tokens.length - 1;
  while (i >= 0 && tokens[i].type === "space") i--;
  if (i < 0 || (tokens[i].type !== "code" && tokens[i].type !== "html")) return "";
  const raw = tokens.slice(i).map((tk) => tk.raw).join("");
  const probe = new marked.Lexer({ gfm: true }).blockTokens(`${raw}\n\n# x`, []);
  if (probe[probe.length - 1].type === "heading") return "";
  tokens.length = i;
  return raw;
}

/**
 * Block tokens grouped into runs of about `size` source characters, so a long doc can render a piece at a time. A longer
 * list or table is cut between items or rows. Each later piece is a token of its own, with `gap`, the space to the one
 * before.
 */
export function chunks(tokens, size = 3000) {
  const out = [];
  let left = 0;
  for (const tk of tokens.flatMap((tk) => pieceTokens(tk, size))) {
    const n = tk.raw?.length ?? 0;
    if (!out.length || left < n || tk.gap !== undefined) { out.push([]); left = size; }
    out[out.length - 1].push(tk);
    left -= n;
  }
  return out;
}

// A table piece also has `lens`, the whole table's cell lengths, so its columns line up, and `from` and `last`, its place.
function pieceTokens(tk, size) {
  if ((tk.type !== "list" && tk.type !== "table") || tk.raw.length <= size) return [tk];
  if (tk.type === "list") {
    return ranges(tk.items.map((it) => it.raw.length), size).map(([from, to]) => {
      const items = tk.items.slice(from, to), start = tk.ordered ? (Number(tk.start) || 1) + from : tk.start;
      return { ...tk, items, start, raw: items.map((it) => it.raw).join(""), ...(from ? { gap: listGap(tk) } : {}) };
    });
  }
  const lens = columnLengths(tk), rowLens = tk.rows.map((r) => r.reduce((n, cell) => n + cell.text.length + 3, 0));
  return ranges(rowLens, size).map(([from, to]) => ({
    ...tk, rows: tk.rows.slice(from, to), lens, from, last: to === tk.rows.length,
    raw: " ".repeat(rowLens.slice(from, to).reduce((a, b) => a + b, 0)), ...(from ? { gap: 0 } : {}),
  }));
}

// [from, to) ranges over `lens` that each add up to at most `size`, or hold one entry.
function ranges(lens, size) {
  const out = [];
  let from = 0, n = 0;
  lens.forEach((len, i) => {
    if (i > from && n + len > size) { out.push([from, i]); from = i; n = 0; }
    n += len;
  });
  out.push([from, lens.length]);
  return out;
}

/** The longest cell text in each column of a table, header included. */
export const columnLengths = (tk) => tk.header.map((h, c) => Math.max(h.text.length, ...tk.rows.map((r) => r[c]?.text.length ?? 0)));

/** The space between a list's items. */
export const listGap = (tk) => (tk.loose ? 8 : 3);

// YAML frontmatter at the top of a doc.
const OPEN = /^\uFEFF?---[ \t]*\r?\n/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*$/m;

function unquote(v) {
  const m = v.match(/^(['"])(.*)\1$/s);
  return m ? m[2] : v;
}

// Splits text into {fields, body}. fields is null when the doc has no frontmatter.
// Each field is {key, value}. A simple reader, not a YAML parser: top-level keys only.
// Indented lines and list items join their key's value. Block scalar marks (| >) are dropped.
export function splitFrontmatter(text) {
  const open = text.match(OPEN);
  if (!open) return { fields: null, body: text };
  const rest = text.slice(open[0].length);
  const close = rest.match(CLOSE);
  if (!close) return { fields: null, body: text };
  const yaml = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length).replace(/^\r?\n/, "");
  const fields = [];
  for (const line of yaml.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const kv = line.match(/^([^\s:#][^:]*):(?:\s+(.*)|\s*)$/);
    if (kv) {
      const value = (kv[2] ?? "").trim();
      fields.push({ key: kv[1].trim(), value: /^[|>][-+]?$/.test(value) ? "" : unquote(value) });
    } else if (fields.length) {
      const f = fields[fields.length - 1], part = line.trim();
      f.value = f.value ? `${f.value}${part.startsWith("- ") ? ", " + part.slice(2) : " " + part}` : part.replace(/^- /, "");
    } else {
      fields.push({ key: "", value: line.trim() });
    }
  }
  return { fields, body };
}

/**
 * Inline tokens flattened into styled runs: {text, bold?, italic?, code?, del?, href?, image?}, plus {br: true} for
 * hard breaks. Nested styles accumulate, e.g. bold inside a link keeps the href.
 */
export function runs(tokens, style = {}) {
  return (tokens ?? []).flatMap((t) => {
    switch (t.type) {
      case "strong": return runs(t.tokens, { ...style, bold: true });
      case "em": return runs(t.tokens, { ...style, italic: true });
      case "del": return runs(t.tokens, { ...style, del: true });
      case "link": return runs(t.tokens, { ...style, href: t.href });
      case "codespan": return [{ ...style, code: true, text: t.text }];
      case "image": return [{ ...style, image: true, href: t.href, text: t.text || t.href }];
      case "br": return [{ br: true }];
      case "checkbox": return [];
      case "text": return t.tokens ? runs(t.tokens, style) : [{ ...style, text: unescape(t.text) }];
      default: return [{ ...style, text: unescape(t.text ?? t.raw ?? "") }];
    }
  });
}

/** Runs cut into word pieces, each carrying its trailing space, so mixed styles can wrap in a flex row. Code spans stay whole. */
export function pieces(list) {
  return list.flatMap((r) => (r.br || r.code ? [r] : (r.text.match(/\S+\s*|\s+/g) ?? []).map((text) => ({ ...r, text }))));
}

/** Whether runs are one plain style throughout, so they can render as a single wrapping text. */
export function plain(list) {
  return list.every((r) => !r.br && !r.bold && !r.italic && !r.code && !r.del && !r.href && !r.image);
}

/**
 * Table column widths: each column's `natural` width when they fit in `avail`, else scaled down to fit, no column
 * below `min` (or its natural width, if smaller).
 */
export function columnWidths(natural, avail, min = 60) {
  const total = natural.reduce((n, w) => n + w, 0);
  if (total <= avail) return natural;
  return natural.map((w) => Math.max(Math.min(w, min), Math.floor((w * avail) / total)));
}

/** The repo path a link in file `from` points at: relative to its folder, or to the root with a leading slash. */
export function resolveLink(from, href) {
  const path = href.split("#")[0];
  if (!path) return null;
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const p of path.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
// Entities decoded, and soft line breaks read as spaces.
const unescape = (s) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]).replace(/[ \t]*\n[ \t]*/g, " ");
