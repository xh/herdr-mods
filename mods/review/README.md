# review

A code review panel. John Haynes wrote it as his own Herdr mod, and it is developed here now. See `CLAUDE.md` for what changed since.

## What it does

Changed files on the left, the selected file's diff on the right, for the shown tab's repo. Scopes: uncommitted, branch, unpushed, an agent's last turn, or every file. Comment on diff lines and send the comments to the tab's agent. Markdown files can show rendered. Open a file in Neovim at the hovered line. Show git-ignored files on request.

## Needs

- Mods: none. Optional: `xh-tabs` (its Review button, and open or closed per space).
- Shared keys (public API): `review.tabs`, `review.comments`, `review.view`, `review.wrap`, `review.numbers`, `review.markdown`, `review.ignored`, `review.commitFilter`, `review.fontSize`. Font and spacing settings, each with a default: `review.codeFont`, `review.textFont`, `review.lineSpacing`, `review.panelSize`, `review.defaultScope`. `review.sendRequest` asks the panel to send.
- Block ids: `review`. Toggling the panel and its `q` key need this id.
- Programs: `git`, `env`, `cp` and `ls` on the repo's machine (run with `on:`). `hc` locally, to send comments. The "Symbols Nerd Font" font for folder icons, if you have it.
- Mod commands (public API): `review.send`, `review.clear`, `review.pull`, `review.focus`.

## Works on

macOS, Linux, Windows app with remote core (remote spaces only). Git runs on the space's machine through `env`, with `cp` and `ls`, all system tools. A local Windows space has no `env`, so the panel shows an error there. Sending comments needs `hc` on the app machine's `PATH`. Motion: none. From a code audit; only macOS has been run so far.

## Layout

A block of its own. Its `mod.json` has `place: none`, so add it by hand:

```json
{ "id": "review", "type": "block", "content": { "mod": "review" }, "size": { "px": 900 }, "min": 400, "max": 1600, "hidden": true }
```

## Suggested keys

- `"cmd-r": { "command": "layout.toggle", "args": { "id": "review" } }`
- `"cmd-shift-r": "review.send"`

## Settings

None in `user/`. The font and spacing keys above are shared state, with defaults in code.

## Checked on

Herdr 0.1.18.

## License

Apache-2.0, with John Haynes' agreement. `vendor/marked.esm.js` is marked, under its own license (`vendor/marked.LICENSE.md`).
