// Running @xh/hoist-cli's xh-server and xh-checkouts, on this computer or on a space's machine.
//
// XH: exec's PATH has no nvm, above all on a remote core, and xh-server needs node and starts
// pnpm. One login shell per machine (login.js) gives PATH, node, home and where the two commands
// are. Later calls run the command directly with that PATH: a shell per status poll would add ~0.5s.

import { exec } from "herdr";
import { viaLogin } from "./login.js";

const PROBE = 'printf "XHPATH=%s\\nXHNODE=%s\\nXHHOME=%s\\nXHSERVER=%s\\nXHCHECKOUTS=%s\\n" "$PATH" "$(command -v node)" "$HOME" "$(command -v xh-server)" "$(command -v xh-checkouts)"';

async function resolve(on) {
  const r = await exec(...viaLogin(["sh", "-c", PROBE]), { on, timeout: 20000 });
  // An interactive shell can print terminal escapes before the first line: match, don't split.
  const get = (key) => r.stdout.match(new RegExp(`${key}=([^\\n]*)`))?.[1]?.trim() || null;
  const [path, node, home] = [get("XHPATH"), get("XHNODE"), get("XHHOME")];
  if (!path || !node || !home) throw new Error(`no node in the login shell${on ? ` on ${on}` : ""}`);
  return {
    path, node, home,
    bin: {
      "xh-server": get("XHSERVER") ?? `${home}/.local/bin/xh-server`,
      "xh-checkouts": get("XHCHECKOUTS") ?? `${home}/.local/bin/xh-checkouts`,
    },
  };
}

// The resolved environment for machine `on` (null: this computer), kept on the view. A failure
// is dropped, so the next call tries again.
export function cliEnv(owner, on = null) {
  owner.cliEnv ??= {};
  const key = on ?? "";
  owner.cliEnv[key] ??= resolve(on).catch((e) => {
    delete owner.cliEnv[key];
    throw e;
  });
  return owner.cliEnv[key];
}

// Call as cli(this, ...) from a view. The command runs itself: its shebang finds node on PATH, and
// a pnpm, asdf, mise or volta shim works too.
export async function cli(owner, cmd, args, timeout = 30000, on = null) {
  const env = await cliEnv(owner, on);
  return exec("/usr/bin/env", [`PATH=${env.path}`, env.bin[cmd], ...args], { timeout, on });
}

// The one line a failed command says, without its program name.
export const why = (r) => ((r.stderr || r.stdout).trim().split("\n").pop() ?? "").replace(/^xh-(server|checkouts): /, "");
