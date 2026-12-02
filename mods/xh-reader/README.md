# xh-reader

## What it does

A markdown docs reader in a pane. Rendered or Source mode, live reload, doc tabs, back and forward through `.md` links, and a text width slider. In Source mode you can comment on lines and send the comments to an agent, one at a time or as a review. Cmd-click a `.md` path in a terminal to open it beside that terminal. `xh-md-picker` opens files in it.

## Needs

- Mods: `xh-md-picker` to pick a file. Optional: `xh-pane` (shows the doc's name in the pane header).
- Shared keys (public API): `xh-reader.open` (a request to open a file), `xh-reader.titles` (read by `xh-pane`), `xh-reader.mode`, `xh-reader.width`, `xh-reader.docs`, `xh-reader.tab`, `xh-reader.comments`.
- Block ids: none.
- Programs: `sh` on the terminal's machine, to resolve a clicked path. `hc` locally, to send comments. `open` for web links.
- Link handler: `.md` and `.markdown` files. List `xh-reader` in the layout root's `link_handlers` to take terminal clicks.

## Works on

macOS, Linux, Windows app with remote core, with two gaps away from macOS: web links open through `open` (macOS only; elsewhere the click does nothing), and sending comments needs `hc` on the app machine's `PATH`. A clicked path is resolved with `sh` on the terminal's machine; on a local Windows terminal that fails and the click goes to the OS opener. From a code audit; only macOS has been run so far.

## Layout

Not a block. It opens as a pane split from the focused one. For terminal clicks, add `"link_handlers": ["xh-reader"]` to the layout root.

## Suggested keys

None of its own. See `xh-md-picker`.

## Settings

None in `user/`. Width and mode are shared state, with defaults in code.

## Checked on

Herdr 0.1.18.

## License

Icons are Lucide, under `icons/LUCIDE-LICENSE.txt`.
