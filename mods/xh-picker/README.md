# xh-picker

## What it does

A "Go to" picker, cloned from Herdr's `picker` mod. Every tab is in one list, most recently shown first, so `cmd-p` then Enter goes back to the last tab. Tabs never shown follow in space order. Type to filter, arrows and Enter to go, `ctrl-d` to close a tab, Esc to leave. The last rows start new work: a tab here, or a space on this computer or on each connected machine.

## Needs

- Mods: `xh-tabs` for the recent order (without it, tabs fall back to space order). Optional: `xh-icon-picker` (space icons; without it a space shows its letter) and `xh-spaces` (repo facts, so a worktree wears its repo's icon). Herdr's shipped `workspace-chrome` for icons.
- Shared keys: reads `xh-tabs.recent`, `xh.spaceIcons`, `xh.iconDir` and `xh.spaceRepos` (each row's space icon). Reads and writes `space.colors` (assigns a color to a space that has none, the same way `xh-spaces` does).
- Block ids: none. It opens as an overlay: `mod.open:xh-picker`.
- Programs: none. Lists machines through `hc machine ls`.

## Works on

macOS, Linux, Windows app with remote core. No programs run. Motion: a spinner on working agents (the same as Herdr's own mods). From a code audit; only macOS has been run so far.

## Layout

Not a block. It opens as a popup overlay (see `mod.json`).

## Suggested keys

`"cmd-p": "mod.open:xh-picker"`

The command palette also lists it as "Go to tab…".

## Settings

None.

## Checked on

Herdr 0.1.20.
