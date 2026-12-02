// Running @xh/hoist-cli's xh-server and xh-checkouts, found in ~/.local/bin.
//
// XH: Herdr's PATH has no nvm, and xh-server needs node and starts pnpm. One login shell gives
// both. Later calls run node directly with that PATH: a shell per status poll would add ~0.5s.

import { exec, home } from "herdr";

async function resolve() {
  const r = await exec("zsh", ["-ilc", 'print -r -- "XHPATH=$PATH"; print -r -- "XHNODE=$(command -v node)"'], { timeout: 20000 });
  // An interactive shell can print terminal escapes before the first line: match, don't split.
  const path = r.stdout.match(/XHPATH=([^\n]*)/)?.[1]?.trim();
  const node = r.stdout.match(/XHNODE=([^\n]*)/)?.[1]?.trim();
  if (!path || !node) throw new Error("no node in the login shell");
  return { path, node };
}

// Call as cli(this) from a view: the resolved shell env is kept on that view.
export async function cli(owner, cmd, args, timeout = 30000) {
  owner.cliEnv ??= resolve().catch((e) => { owner.cliEnv = null; throw e; });
  const { path, node } = await owner.cliEnv;
  return exec("/usr/bin/env", [`PATH=${path}`, node, `${home()}/.local/bin/${cmd}`, ...args], { timeout });
}

// The one line a failed command says, without its program name.
export const why = (r) => ((r.stderr || r.stdout).trim().split("\n").pop() ?? "").replace(/^xh-(server|checkouts): /, "");
