// Markdown for the review panel's rendered view: marked's tokens, flattened into what the renderer lays out.

import { marked } from "./vendor/marked.esm.js";

/** Block tokens of `text`, GitHub-flavored. */
export function parse(text) {
  return marked.lexer(text, { gfm: true });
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
