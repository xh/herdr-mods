// Master copy. mods/xh-agents/square.js is a copy of this file (mods can't import from another
// mod's folder): edit here, then copy it there.
//
// The XH status square, shared by xh-servers (status bar, popup) and xh-agents (sub-terminal
// and server rows), so both draw it the same way. An inline Hoist server's square is split diagonally, its
// lower-right half darker. The dark half is an SVG cut to the square's rounded corners, one per
// size: inline-<size>.svg in this folder.

import { div, svg } from "gpui-kit";

const RADIUS = { 6: 1.5, 7: 2, 8: 2 };

// color fills the square. ring draws an empty square with a border in that color instead.
export function square(color, size = 8, { inline = false, pulse = false, ring = null } = {}) {
  const el = div().size(size).flex_none().rounded(RADIUS[size] ?? 2).relative();
  if (ring) return el.border(1).border_color(ring);
  return el.bg(color)
    .when(inline, d => d.child(svg(`mods/xh-servers/inline-${size}.svg`)
      .absolute().top(0).left(0).size(size).text_color(darken(color, 0.45))))
    .when(pulse, d => d.loop("opacity", { from: 0.25, to: 1, period: 1000 }));
}

// Mix a #rrggbb color toward black by f (0..1).
function darken(hex, f) {
  if (!/^#[0-9a-f]{6}/i.test(hex)) return hex;
  return "#" + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - f))
    .toString(16).padStart(2, "0")).join("");
}
