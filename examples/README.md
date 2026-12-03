# Examples

- `mods.txt`: every mod, core on and extras off. Copy it to `~/.config/herdr-app/user/herdr-mods/mods.txt`, then turn lines on or off to match the developer's picks.
- `layouts/xh.json` and `layouts/xh.svg`: a layout wiring the core mods together, with no extras. Copy both into `~/.config/herdr-app/layouts/` and pick it with `layout.switch`. It expects every mod it names to be linked: fit it to the picks as the README's quick start says. An extra goes in only when its block is added from its README.
- `themes/xh.json`: the XH theme the layout uses. Copy it into `~/.config/herdr-app/themes/`.
- `keys.md`: suggested keys to add by hand.

The layout's panes are square (`"radius": 0`): rounded pane frames cost the most to draw on a machine without a GPU. The mods round only small elements (buttons, chips, rows), never a pane header, tab bar or sidebar.
