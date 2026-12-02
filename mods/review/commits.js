// The commit list under the file list: the branch's recent history and what isn't pushed.

/** Format for `git log` output that `parseCommits` reads. The body goes last: it may hold anything. */
export const LOG_FORMAT = "--format=%H%x1f%an%x1f%ae%x1f%at%x1f%cn%x1f%ct%x1f%D%x1f%s%x1f%b%x1e";

/** `git log` output in LOG_FORMAT as commits; `unpushed` is `git rev-list` output of hashes on no remote. */
export function parseCommits(log, unpushed) {
  const local = new Set(unpushed.split("\n").filter(Boolean));
  return log.split("\x1e").filter((r) => r.trim()).map((r) => {
    const [hash, author, email, at, committer, time, refs, subject, ...body] = r.replace(/^\n/, "").split("\x1f");
    return {
      hash, author, email, at: Number(at), committer, time: Number(time),
      refs: refs ? refs.split(", ") : [], subject, body: body.join("\x1f").trimEnd(), pushed: !local.has(hash),
    };
  });
}

/** `git show --shortstat` output as counts. */
export function parseShortstat(text) {
  const n = (re) => Number(re.exec(text)?.[1] ?? 0);
  return { files: n(/(\d+) files? changed/), add: n(/(\d+) insertions?/), del: n(/(\d+) deletions?/) };
}

/** `text`'s lines, cut at `maxLines` or `maxChars` in all; `more` counts the lines left out. */
export function clip(text, maxLines, maxChars) {
  const all = text.split("\n"), lines = [];
  let used = 0;
  for (let i = 0; i < all.length; i++) {
    if (i === maxLines) return { lines, more: all.length - i };
    if (used + all[i].length > maxChars) {
      lines.push(`${all[i].slice(0, maxChars - used)}…`);
      return { lines, more: all.length - i - 1 };
    }
    lines.push(all[i]);
    used += all[i].length;
  }
  return { lines, more: 0 };
}

/** Seconds as a compact age: "<1m", "5m", "3h", "2d", "2w", "3mo", "2y". */
export function age(seconds) {
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (m < 1) return "<1m";
  if (h < 1) return `${m}m`;
  if (d < 1) return `${h}h`;
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}
