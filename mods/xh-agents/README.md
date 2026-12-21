# xh-agents

## What it does

The agents list, cloned from Herdr's `agents` mod, drawn as a tree. Each agent row has two lines: the space (or session) and the branch. Sub-terminals and Hoist dev servers hang under the agent that started them, with a status square. Header buttons fold all, show only active agents, show only this computer's agents, and cycle the sort: Priority, Grouped by space, Grouped by stack. The stack sort lists each stack's agents with its lead on top, and right-clicking a stack adds a repo or tears it down. Worktree spaces wear their repo's mark. An agent's age and the Priority order use the core's `since`, so both Macs agree. Agents from older cores, which send no `since`, fall back to times this mod records itself.

## Needs

- Mods: Herdr's shipped `workspace-chrome` for icons. Optional: `xh-spaces` (space colors and repo facts), `xh-icon-picker` (space icons; without it a space shows its letter), `xh-servers` (server rows), `xh-worktree` (makes the stacks) and `xh-menu` (a stack's right-click menu).
- Shared keys: reads `space.colors`, `xh.spaceIcons`, `xh.iconDir`, `xh.spaceRepos` and `xh-servers`. Writes `agents.sort`, `xh-agents.activeOnly`, `xh-agents.localOnly`, and `sidebar.width` and `sidebar.collapsed` (the sidebar collapse toggle).
- Block ids: `sidebar` (optional, for the collapse toggle).
- Programs: none. Opens server logs through `hc run`, which runs `xh-server logs`.
- Server rows need each server's owner: set `XH_SERVER_OWNER` from `HC_TERMINAL_ID` in your shell's env (for zsh, `~/.zshenv`): `if [[ -n $HC_TERMINAL_ID ]]; then export XH_SERVER_OWNER=$HC_TERMINAL_ID; fi`.

## Works on

macOS, Linux, Windows app with remote core. No programs run (server logs open in an `hc` terminal). Server rows need `xh-servers`, which is macOS and Linux only. Motion: a spinner on working agents, and a pulsing square while a server starts or stops. From a code audit; only macOS has been run so far.

## Layout

Drop-in for the shipped `agents` mod: `{ "mod": "xh-agents" }` in the sidebar.

## Suggested keys

None.

## Settings

None in `user/`.

## Checked on

Herdr 0.1.20.
