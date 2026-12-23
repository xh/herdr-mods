// Master copy. mods/xh-agents/servers.js is a copy of this file (mods can't import from another
// mod's folder): edit here, then copy it there. tests/xh-servers.test.mjs checks they match.
//
// Reading `xh-server status --all --json` (@xh/hoist-cli). Pure: no herdr imports.

export const PROCS = ["rsbuild", "grails"];
// The Hoist libraries the Checkouts dialog offers to add, with xh-checkouts' short names.
export const HOIST_LIBS = [
  { id: "@xh/hoist", name: "hoist-react" },
  { id: "io.xh:hoist-core", name: "hoist-core" },
];

// A Gradle id (group:name) is Grails', an npm name is Rsbuild's.
export const procOf = (id) => (id.includes(":") ? "grails" : "rsbuild");
const norm = (path) => (path ?? "").replace(/\/+$/, "");
const has = (list, id) => (list ?? []).some((c) => c.id === id);

// This folder's stack first (even when stopped), then any other stack with something up.
export function stacksToShow(data) {
  const all = data?.stacks ?? [];
  const mine = all.find((s) => s.root === data?.root);
  const others = all.filter((s) => s !== mine && PROCS.some((p) => s[p].state !== "stopped"));
  return mine ? [mine, ...others] : others;
}

// The process started with at least one local checkout (hoist-react, hoist-core or a companion
// package): its square is split.
export const isInline = (s, p) => (s?.[p]?.checkouts ?? []).length > 0;
// The record lists that id, so the next start or restart builds against its checkout.
export const inRecord = (s, id) => has(s?.record, id);

// A running process started with other checkouts than the record now lists for it.
export function needsRestart(s, p) {
  const e = s?.[p];
  if (!e || e.state === "stopped" || e.external) return false;
  const key = (list) => (list ?? []).filter((c) => procOf(c.id) === p).map((c) => `${c.id}=${norm(c.path)}`).sort().join("\n");
  return key(e.checkouts) !== key(s.record);
}

// Stopped with a failing exit that nobody asked for.
export const crashed = (e) =>
  e?.state === "stopped" && e.exitCode != null && e.exitCode !== 0 && !e.stoppedByRequest;

// Rsbuild's URLs for a phone or another device, likeliest first. Null unless it runs with --lan.
// XH: the CLI lists every address the machine has. Tailscale's (100.64.0.0/10) works only for a
// device on the tailnet, and a .1 is usually a network this machine hosts itself, such as a VM bridge.
export function lanUrls(s) {
  const urls = s?.rsbuild?.lanUrls;
  if (!urls) return null;
  const rank = (url) => {
    const [a, b, , d] = url.split(/[/:]+/)[1].split(".").map(Number);
    return d === 1 ? 2 : a === 100 && b >= 64 && b < 128 ? 1 : 0;
  };
  return [...urls].sort((x, y) => rank(x) - rank(y));
}

// Owner (the XH_SERVER_OWNER that started it) -> [{stack, proc}], for servers that are up or crashed.
// XH: an owner is a terminal id on the servers' machine. For a remote machine (data.machine), it
// gets that machine's prefix, so it matches the agent's address as Herdr shows it ("studio/t7").
export function serversByOwner(data) {
  const out = new Map();
  const pre = data?.machine ? `${data.machine}/` : "";
  for (const s of data?.stacks ?? []) {
    for (const p of PROCS) {
      const e = s[p];
      if (!e?.owner || (e.state === "stopped" && !crashed(e))) continue;
      const owner = e.owner.includes("/") ? e.owner : pre + e.owner;
      if (!out.has(owner)) out.set(owner, []);
      out.get(owner).push({ stack: s, proc: p });
    }
  }
  return out;
}

export const serverName = (s, p) => [s.app, p, s[p]?.port].filter(Boolean).join("-");
