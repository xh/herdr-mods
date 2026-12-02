// Cmd-click on a markdown path in a terminal: open it in the reader beside that terminal.
// A reader already in the clicked terminal's tab gets it as a doc tab (shared "xh-reader.open",
// as xh-md-picker does). Otherwise a new reader splits right of the clicked pane.
import { exec, panes, run, setShared } from "herdr";
import { rawMdPath } from "./links.js";

// Resolves ~ (that machine's $HOME) and relative paths (against the terminal's folder),
// and prints the path if it is a file.
async function resolveFile(path, cwd, on) {
  const script = 'p="$1"; case "$p" in "~/"*) p="$HOME/${p#"~/"}";; /*) ;; *) [ -n "$2" ] && p="$2/$p";; esac; [ -f "$p" ] && printf %s "$p"';
  const r = await exec("sh", ["-c", script, "sh", path, cwd ?? ""], { on, timeout: 5000 }).catch(() => null);
  return r?.code === 0 && r.stdout ? r.stdout : null;
}

export async function handleLink({ link, source }) {
  if (link.kind !== "file") return "pass";
  const on = source.machine ?? null;
  // XH: Herdr gives no path for remote terminals, so read it from the raw text there.
  const path = link.path ?? rawMdPath(link.raw);
  if (!path) return "pass";
  const file = await resolveFile(path, source.cwd, on);
  if (!file) return "pass";

  const reader = source.tab ? panes().find((p) => p.mod === "xh-reader" && p.tab === source.tab) : null;
  if (reader) {
    setShared("xh-reader.open", { id: `${Date.now()}-${Math.random()}`, at: Date.now(), pane: reader.pane, tab: source.tab, file });
    run("pane.focus", { pane: reader.pane });
  } else {
    run("pane.split", { direction: "right", ...(source.pane ? { pane: source.pane } : {}), mod: "xh-reader", props: { file, on } });
  }
  return "handled";
}
