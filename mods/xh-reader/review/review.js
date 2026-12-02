// Review comments on a file's lines: anchoring and the message sent to an agent.
// No herdr or gpui imports, so Node can test it and other mods can copy it.

const CONTEXT = 2;
const HEADING = /^#{1,6}\s/;
const FENCE = /^\s*(```|~~~)/;

// Lines as an editor numbers them: CR stripped, no extra line for a final newline.
export function splitLines(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

// The nearest markdown heading at or above a 1-based line, ignoring fenced code.
export function headingAbove(lines, line) {
  let fenced = false, found = null;
  for (let i = 0; i < Math.min(line, lines.length); i++) {
    if (FENCE.test(lines[i])) fenced = !fenced;
    else if (!fenced && HEADING.test(lines[i])) found = lines[i].trim();
  }
  return found;
}

export function makeComment({ file, on, start, end, lines, text }) {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    file, on: on ?? null, start, end,
    quote: lines.slice(start - 1, end),
    heading: headingAbove(lines, start),
    text, outdated: false,
  };
}

const matchesAt = (lines, quote, start) => quote.every((q, i) => lines[start - 1 + i] === q);

// Follows a comment's quoted lines after the file changed. Same object when nothing moved.
export function reanchor(c, lines) {
  if (matchesAt(lines, c.quote, c.start)) return c.outdated ? { ...c, outdated: false } : c;
  let best = null;
  for (let s = 1; s + c.quote.length - 1 <= lines.length; s++) {
    if (matchesAt(lines, c.quote, s) && (best === null || Math.abs(s - c.start) < Math.abs(best - c.start))) best = s;
  }
  if (best === null) return c.outdated ? c : { ...c, outdated: true };
  return { ...c, start: best, end: best + c.quote.length - 1, heading: headingAbove(lines, best), outdated: false };
}

export function relPath(file, cwd) {
  if (!cwd) return file;
  const root = cwd.endsWith("/") ? cwd : cwd + "/";
  return file.startsWith(root) ? file.slice(root.length) : file;
}

export function formatComment(c, lines, cwd) {
  const range = c.start === c.end ? `line ${c.start}` : `lines ${c.start}-${c.end}`;
  let head = `${relPath(c.file, cwd)} ${range}`;
  if (c.outdated) head += " (outdated: the text has changed since)";
  if (c.heading) head += `, under "${c.heading}"`;
  head += ":";

  const rows = [];
  if (c.outdated || !lines) c.quote.forEach((text, i) => rows.push({ n: c.start + i, text, marked: true }));
  else {
    const from = Math.max(1, c.start - CONTEXT), to = Math.min(lines.length, c.end + CONTEXT);
    for (let n = from; n <= to; n++) rows.push({ n, text: lines[n - 1], marked: n >= c.start && n <= c.end });
  }
  const width = String(Math.max(...rows.map((r) => r.n))).length;
  const body = rows.map((r) => `${r.marked ? ">  " : "   "}${String(r.n).padStart(width)}  ${r.text}`.trimEnd());
  // A fence longer than any backtick run in the quote, so quoted fences can't close it.
  const longest = Math.max(2, ...rows.map((r) => (r.text.match(/`+/g) ?? []).reduce((m, run) => Math.max(m, run.length), 0)));
  const fence = "`".repeat(longest + 1);
  return [head, fence, ...body, fence, "", `Comment: ${c.text}`].join("\n");
}

export function formatMessage(comments, linesByFile, cwd) {
  const blocks = comments.map((c) => formatComment(c, linesByFile[c.file] ?? null, cwd));
  return blocks.length === 1 ? blocks[0] : [`Review comments (${blocks.length}):`, ...blocks].join("\n\n");
}
