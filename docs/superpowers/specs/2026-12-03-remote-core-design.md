# Worktrees, stacks and dev servers with a remote core

Status: approved 2026-12-03. Branch `feature/remote-core`.

## Why

The worktree dialog, the Stack dialog and the dev-server status bar are the core of the XH workflow. They must work for a Windows app whose spaces live on a Linux workspace, and keep working on the Macs. A test on such a setup found:

- The worktree helper opens the new space by calling back from the remote machine to the app's core (`--open-from`). The remote core can't reach the app's core there, so the space never opens.
- `xh-servers` runs every command on the app's own machine: `exec` without `on:`, `zsh -ilc` locally, paths from `home()`, URLs through macOS `open`.
- `xh-agents` matches a server's owner (a bare terminal id) against agent addresses, which carry the machine prefix for remote terminals.
- The menus open `xh-worktree` by name and show its items even when it isn't installed.
- The helpers run through `zsh -ilc`. A workspace whose login shell is bash, with node from a version manager set up there, finds no node.
- Doc gaps in the Windows section of the README.

## Goals

- New worktree, Stack and Remove work in remote spaces when the remote core can't reach the app's core.
- The dev-server bar and popup show and drive the stacks on the focused space's machine.
- One code path for every setup. The Macs keep working, with no reverse link needed.
- Nothing site-specific: port forwarding and tunnels stay out of this repo.

## Non-goals

- Worktrees in local Windows spaces through the helpers (no bash there). They keep the plain `git worktree add`.
- Forwarding server ports to the app's machine.
- Shells other than bash and zsh as the login shell for helpers.

## Approaches for opening the new space

1. **Adoption (picked).** The helper starts the new space's terminal on its own core with `hc run --label herdr.space=<new id> --label herdr.tab=<new id>`. Herdr shows a terminal with those labels as a new space, on any window connected to that core. Tested 2026-12-03, laptop window and Studio core: the space appeared with the checkout as its folder, and closing its terminal removed it. No reverse link and no waiting in the app.
2. **App-side waiter.** The helper writes a result file and the app polls it, then runs `space.new`. It needs a long-lived mod copy to wait in, and more moving parts.
3. **Keep the callback on the Macs, add a fallback.** Two code paths.

Adoption doesn't move focus. Focus comes back through a token: the dialog records a random token in shared `xh-worktree.focus`, and passes it to the helper, which labels the new terminal `xh.focus=<token>`. `xh-spaces`, always on screen, selects the space and tab of a terminal whose token this window asked for, then drops the token. Only the window that asked moves. Without `xh-spaces` the space still opens, without focus.

## Design

### Login shell

A small pure module, `login.js`, copied into `xh-worktree` and `xh-servers` (mods can't share code): `LOGIN = ["sh", "-c", 'exec "${SHELL:-/bin/bash}" -ilc \'exec "$0" "$@"\' "$@"', "login"]`. Every helper, `xh-server` and node run goes through it, on the machine it targets. It replaces the hard-coded `zsh -ilc`.

### Worktree helper (`xh-worktree`)

- Drop `--open-from` and `--open-as`. Add `--focus-token T`.
- `--open` starts the new terminal with `hc run --bg --keep --outlive-parent --json --cwd <path> --label herdr.space=<id> --label herdr.tab=<id> [--label xh.focus=T]`. `--into-space ID` reuses that space's id (any `machine/` prefix stripped) with a new tab id. `--claude` runs Claude in the login shell and leaves the shell open after it exits. `--name N` adds `-n N`, `--task TEXT` passes the first prompt as Claude's argument. `--no-focus` leaves out the focus label.
- `--print` prints the path and the new terminal's bare address, as before.
- An out-of-date helper fails on `--focus-token`: the dialog says to update it.

### Dialogs (`xh-worktree` main and stack)

- Pass `--focus-token` instead of the core id. Record the token in shared `xh-worktree.focus` (`[{token, at}]`, entries older than an hour dropped).
- Run helpers and the stack driver through `LOGIN`.

### Focus (`xh-spaces`)

On render, when `xh-worktree.focus` holds tokens: find terminals whose `labels["xh.focus"]` matches, map each to its space and tab through `panes()` and `spaces()`, `space.select` and `tab.select` it, and remove the token.

### Missing worktree mod (`xh-menu`, `xh-new-menu`, `xh-spaces`)

Each reads `mods/xh-worktree/mod.json` once at start (`readTextFile`, which works through a link). When it's missing, they hide the worktree and stack items.

### Dev servers (`xh-servers`, `xh-agents`)

- The target machine is the focused space's machine. The folder is the focused terminal's live folder, else the space's.
- `cli(owner, cmd, args, timeout, on)` resolves, once per machine through `LOGIN`: `PATH`, `node`, `$HOME` and the path of the command (`command -v`, falling back to `~/.local/bin`). Then it runs `env PATH=... node <cmd path> ...` with `on`.
- Shared `xh-servers` gains `machine` and `home`. The popup and Checkouts dialog act on that machine. Paths show `~` against that machine's home.
- URLs open by platform from `window().platform`: `open` on macOS, `xdg-open` on Linux, `explorer.exe` on Windows. The host is `localhost`, or `user/xh-servers/config.json` `hosts[machine]`.
- `serversByOwner` qualifies a bare owner with `data.machine`, so `xh-agents` finds remote owners.
- `xh-worktree`'s `xhServer` (stop servers before removing a worktree) uses `LOGIN` too.

### Docs

README Windows section: `Push-Location` before the copy loop; PowerShell for the layout and theme copy; a Windows layout without `xh-photo` (`examples/layouts/xh-windows.json`); install `xh-worktree` and `xh-servers` there, with what each needs on the workspace; no reverse link needed. Mod READMEs updated to match.

## Left to the builder

Names of helper functions, test layout, exact README wording.

## Verify

- Node tests for `login.js`, the token and label helpers, `serversByOwner` with a machine, and the helper's `--open` command line (bash test with a fake `hc`).
- `herdr-app check` for every changed mod.
- On the Macs: new worktree locally and in a Studio space from the laptop window, a stack, Remove, the server bar on a local and a Studio space.
- On the Windows setup: the client tester runs the same list.
