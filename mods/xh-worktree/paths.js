// Where xh-worktree's helper scripts (xh-worktree, xh-stack.mjs) live, and which node runs them.
// Pure: no Herdr imports, so node tests can load it. Settings come from
// user/xh-worktree/config.json: { "remoteDir": "~/tools/xh-worktree", "node": "/opt/node/bin/node" }.

const DEFAULT_REMOTE = ".local/share/herdr-mods/xh-worktree";

// The folder holding the helpers on the machine `on` (null: this computer). `userHome` is that
// machine's home, `appHome` this app's home. Locally the helpers sit in the mod's own folder.
export function helperDir(on, userHome, config, appHome) {
  if (!on) return `${appHome}/mods/xh-worktree`;
  const dir = config?.remoteDir;
  if (!dir) return `${userHome}/${DEFAULT_REMOTE}`;
  const expanded = dir === "~" || dir.startsWith("~/") ? userHome + dir.slice(1) : dir;
  return expanded.length > 1 ? expanded.replace(/\/+$/, "") : expanded;
}

// The node that runs xh-stack.mjs: config.node on another machine (its PATH may lack node), else "node".
export function helperNode(on, config) {
  return (on && config?.node) || "node";
}

// config.json's text (null when missing) as an object. Anything unreadable is {}.
export function parseConfig(text) {
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// The settings file, relative to the app home.
export const CONFIG = "user/xh-worktree/config.json";
