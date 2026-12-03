// Reading @xh/hoist-cli's `xh-server status --json --dir <checkout>`. Pure: node tests load it.

export const PROC_TITLES = { rsbuild: "Rsbuild", grails: "Grails" };

// The dev servers up in the app at `top`: ["rsbuild", "grails"], or [] when none.
// XH: status for a folder that is no app still lists other apps' running stacks, with a null
// root. Only the stack whose root is `top` itself counts. A login shell can print noise before
// the JSON, so it starts at the first line that opens with "{".
export function upServers(stdout, top) {
  const at = (stdout ?? "").search(/^\{/m);
  if (at < 0) return [];
  const data = JSON.parse(stdout.slice(at));
  const norm = (p) => (p ?? "").replace(/\/+$/, "");
  if (!data?.root || norm(data.root) !== norm(top)) return [];
  const stack = (data.stacks ?? []).find((s) => norm(s.root) === norm(top));
  return Object.keys(PROC_TITLES).filter((p) => stack?.[p] && stack[p].state !== "stopped");
}

// "Its dev servers (Rsbuild, Grails) stop too.", or "" when none run.
export function serversNote(up) {
  if (!up?.length) return "";
  return `Its dev servers (${up.map((p) => PROC_TITLES[p]).join(", ")}) stop too.`;
}

// The line a failed xh-server call ends with, without the program name.
export function xhServerWhy(r) {
  const lines = `${r?.stderr ?? ""}\n${r?.stdout ?? ""}`.split("\n").map((l) => l.trim()).filter(Boolean);
  const own = lines.filter((l) => l.startsWith("xh-server: ")).pop();
  return (own ?? lines.pop() ?? `exit ${r?.code}`).replace(/^xh-server: /, "");
}
