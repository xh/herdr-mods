// Moving the window that asked to a space the worktree helper opened on its machine's core.
// Pure: node tests load it. The dialog adds a token here and passes it to the helper, which
// labels the new terminal xh.focus=<token>. xh-spaces (always on screen) does the moving: see
// its focus.js. Only this window holds the token, so other windows on the same core stay put.

export const FOCUS = "xh-worktree.focus";
const HOUR = 3600_000;

export const newToken = () => Array.from({ length: 4 }, () => Math.floor(Math.random() * 2 ** 32).toString(16).padStart(8, "0")).join("");

// The shared list with `token` added and entries older than an hour dropped.
export function addToken(list, token, now = Date.now()) {
  return [...(Array.isArray(list) ? list : []).filter((e) => e && now - e.at < HOUR), { token, at: now }];
}
