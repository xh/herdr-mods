// Where a space icon's SVG is. Copied into xh-spaces, xh-agents, xh-picker and xh-icon-picker, since mods can't
// import from each other; tests/xh-icon-bundle.test.mjs checks the copies match. No Herdr imports.
//   dir: shared("xh.iconDir"), the unpacked icons (app-home-relative), set by xh-spaces once they are on disk.
//   value: "lucide:<name>" (outline) or a bare Font Awesome Solid name.
// Null until the icons are unpacked: the caller draws its letter tile instead.
export const isLucide = (value) => value.startsWith("lucide:");

export function iconPath(dir, value) {
  if (!dir || !value) return null;
  return isLucide(value) ? `${dir}/lucide/${value.slice(7)}.svg` : `${dir}/solid/${value}.svg`;
}
