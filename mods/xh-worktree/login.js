// Running a command through the user's login shell, on this machine or a remote one (`on:`).
// Pure: node tests load it. mods/xh-servers/login.js and mods/xh-agents/login.js are copies (mods can't import from another
// mod's folder): edit all three. tests/xh-login.test.mjs checks they match.
//
// XH: `exec` gets a bare PATH, above all on a remote core, while node, pnpm and version managers
// are set up in the login shell's rc files. $SHELL is the person's own (bash or zsh), /bin/bash
// when unset; -i loads .bashrc or .zshrc too. The command keeps its argv: no quoting needed.
export const LOGIN = ["sh", "-c", 'exec "${SHELL:-/bin/bash}" -ilc \'exec "$0" "$@"\' "$@"', "login"];

// exec's program and args for `argv` run through LOGIN: exec(...viaLogin(["node", "x.mjs"]), opts).
export const viaLogin = (argv) => [LOGIN[0], [...LOGIN.slice(1), ...argv]];
