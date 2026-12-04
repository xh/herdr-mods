// Moving to a space xh-worktree's helper opened (see mods/xh-worktree/focus.js). Pure: node tests
// load it. The helper starts the space's terminal on its machine's core with labels herdr.space,
// herdr.tab and xh.focus=<token>. A token this window asked for (shared "xh-worktree.focus")
// means: select that space and tab once it shows, then drop the token.

export const FOCUS = "xh-worktree.focus";

// [{token, space, tab}] for pending tokens whose terminal's space is shown. Remote terminal
// addresses carry "<machine>/"; their labels hold ids local to that machine.
export function focusMatches(pending, terms, spaces) {
  const want = new Set((Array.isArray(pending) ? pending : []).map((e) => e?.token).filter(Boolean));
  if (!want.size) return [];
  const out = [];
  for (const t of terms ?? []) {
    const l = t?.labels ?? {};
    const token = l["xh.focus"];
    if (!token || !want.has(token) || !l["herdr.space"]) continue;
    const slash = (t.address ?? "").lastIndexOf("/");
    const pre = slash > 0 ? t.address.slice(0, slash + 1) : "";
    const space = spaces?.find((s) => s.id === pre + l["herdr.space"]);
    if (!space) continue;
    // A new tab in a space already shown can lag its terminal: wait for it, or the window would
    // land on the space's old tab with the token spent.
    const tab = l["herdr.tab"] ? pre + l["herdr.tab"] : null;
    if (tab && !(space.tabs ?? []).some((x) => x.id === tab)) continue;
    out.push({ token, space: space.id, tab });
    want.delete(token);
  }
  return out;
}

// The pending list without the tokens just handled.
export const withoutTokens = (pending, done) => (Array.isArray(pending) ? pending : []).filter((e) => !done.some((d) => d.token === e?.token));
