# xh-pane

## What it does

A pane header, cloned from Herdr's `pane` mod. It shows the program's icon, the agent's name or the terminal's title, the folder and the agent's status, with buttons to split, zoom and close. It adds:

- The focused pane's header has a 2px bar in its space's color.
- A pane on another machine gets a cyan-washed header and a machine badge, so a remote terminal is hard to mistake for a local one.
- An `xh-reader` pane shows its current doc's name and folder.

## Needs

- Mods: Herdr's shipped `workspace-chrome` for the spinner. Optional: `xh-reader` (doc titles and its book icon, used only for `xh-reader` panes), `xh-spaces` (space colors).
- Shared keys: reads `space.colors` and `xh-reader.titles`.
- Block ids: none.
- Programs: none.

## Works on

macOS, Linux, Windows app with remote core. No programs run. Motion: a spinner on working agents (the same as Herdr's own mods). From a code audit; only macOS has been run so far.

## Layout

Drop-in for the shipped `pane` mod, as a pane header:

```json
{ "tab": "active", "pane": { "header": { "content": { "mod": "xh-pane" }, "reveal": "always", "height": 26, "position": "top" } } }
```

## Suggested keys

None.

## Settings

None.

## Checked on

Herdr 0.1.18.
