# Examples

- `layouts/xh.json` and `layouts/xh.svg`: a full layout wiring the mods together. Copy both into `~/.config/herdr-app/layouts/` and pick it with `layout.switch`. It expects every mod it names to be linked: drop the blocks of mods you skip. `xh-photo` shows `~/Pictures/Herdr` until you set its `props.folder`.
- `themes/xh.json`: the XH theme the layout uses. Copy it into `~/.config/herdr-app/themes/`.
- `keys.md`: suggested keys to add by hand.

On a machine without a GPU, set the layout's pane `"radius"` to `0`: rounded pane frames are the costliest thing to draw there. The mods round only small elements (buttons, chips, rows), never a pane header, tab bar or sidebar.
