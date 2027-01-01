# xh-tabs

## What it does

A tab bar, cloned from Herdr's `tabs` mod. It adds:

- The active tab's underline takes its space's color (shared `space.colors`).
- Agent tabs follow their agent's session name (Claude Code's `/rename`), unless you named the tab by hand.
- A record of recently shown tabs, newest first, in shared `xh-tabs.recent`. `xh-picker` sorts by it.
- A Review button that toggles the `review` block, and a Files button for Herdr's panel.
- Opening the `review` block (button or key) gives it the keyboard. Restoring it on a space switch does not.
- Side blocks (`panel`, `review`) are remembered per space.
- Windows-style window buttons when the window draws its own.

## Needs

- Mods: Herdr's shipped mods for icons (`workspace-chrome`, `pane`, `changes`, `files`). Optional: `xh-new-menu` (the `+` button opens it), `review` (the Review button), `xh-spaces` (space colors).
- Shared keys: writes `xh-tabs.recent` and `xh-tabs.synced`. Reads `space.colors` and `workspace.panels`. `xh-tabs.recent` is public API: `xh-picker` reads it.
- Block ids: `panel` and `panel-body` (Herdr's side panel stack), `review` (the review block). Each is optional.
- Programs: none. Tab name sync labels agent terminals through `hc` (`xh.tab-name`).

## Works on

macOS, Linux, Windows app with remote core. No programs run. Window buttons switch to Windows style when the window draws its own. Motion: a spinner on working agents (the same as Herdr's own mods). From a code audit; only macOS has been run so far.

## Layout

Drop-in for the shipped `tabs` mod: `{ "mod": "xh-tabs" }` in the tab bar block.

## Suggested keys

None of its own. The Review button matches `cmd-r` bound to `{ "command": "layout.toggle", "args": { "id": "review" } }`. The command palette lists the same toggle as "Toggle Review panel".

## Settings

None.

## Checked on

Herdr 0.1.20.
