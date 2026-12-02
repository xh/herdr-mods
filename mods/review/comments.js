// Line comments on the review diff: anchoring, inline layout, and the message sent to an agent.

/** Where a diff row lives: the new file for added and context lines, the old one for removed. */
export function anchorOf(row) {
  if (row.kind === "+" || row.kind === " ") return { side: "new", line: row.next };
  if (row.kind === "-") return { side: "old", line: row.old };
  return null;
}

/** Row `i` with up to `ctx` rows either side from its own hunk, numbered, the commented one marked `>`. */
export function snippet(rows, i, ctx = 1) {
  let lo = i, hi = i;
  while (lo > 0 && i - lo < ctx && anchorOf(rows[lo - 1])) lo--;
  while (hi < rows.length - 1 && hi - i < ctx && anchorOf(rows[hi + 1])) hi++;
  const span = rows.slice(lo, hi + 1);
  const width = Math.max(...span.map((r) => String(anchorOf(r).line).length));
  return span.map((r, k) => `${lo + k === i ? ">" : " "} ${String(anchorOf(r).line).padStart(width)} ${r.kind} ${r.text}`.trimEnd());
}

/** `text` broken into lines of at most `cols` characters, at spaces where it can. */
export function wrap(text, cols) {
  const out = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (let word of para.split(" ")) {
      while (word.length > cols) {
        if (line) { out.push(line); line = ""; }
        out.push(word.slice(0, cols));
        word = word.slice(cols);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

/** Diff rows with each comment after its anchor row; ones whose line isn't in the diff first, `stale`. */
export function layoutDiff(rows, comments) {
  const at = new Map(), placed = new Set();
  for (const c of [...comments].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const key = `${c.side}:${c.line}`;
    at.set(key, [...(at.get(key) ?? []), c]);
  }
  const items = [];
  rows.forEach((row, index) => {
    items.push({ row, index });
    const a = anchorOf(row), here = a && at.get(`${a.side}:${a.line}`);
    if (here) for (const comment of here) { items.push({ comment }); placed.add(comment); }
  });
  const stale = comments.filter((c) => !placed.has(c)).map((comment) => ({ comment, stale: true }));
  return [...stale, ...items];
}

/** The message for an agent: per comment its location, the diff around it, then the note. */
export function formatReview(repo, comments) {
  const sorted = [...comments].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const blocks = sorted.map((c) => [
    `${c.file}:${c.line}${c.side === "old" ? " (removed)" : ""}`,
    ...c.context,
    ...c.text.split("\n").map((l) => l.trim()).filter(Boolean),
  ].join("\n"));
  return [`Review comments on ${repo}:`, "", blocks.join("\n\n")].join("\n");
}
