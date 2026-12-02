// Decides what a link clicked in the reader does. No herdr imports, so Node can test it.

function normalize(path) {
  const out = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return "/" + out.join("/");
}

export function resolveLink(fromFile, href) {
  if (/^https?:\/\//i.test(href)) return { kind: "web", url: href };
  const target = href.split("#")[0];
  if (!target || !/\.(md|markdown)$/i.test(target)) return { kind: "other" };
  const dir = fromFile.slice(0, fromFile.lastIndexOf("/"));
  return { kind: "md", path: normalize(target.startsWith("/") ? target : `${dir}/${target}`) };
}

// The file path in a terminal link's raw text, for clicks Herdr could not resolve (remote terminals).
// Drops quotes, a file:// prefix and line suffixes (:12, :12:3, :5-12, #L5, #L5-L12). Null if not markdown.
export function rawMdPath(raw) {
  let p = raw.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (/^file:\/\//i.test(p)) {
    try { p = decodeURIComponent(p.replace(/^file:\/\/[^/]*/i, "")); } catch { return null; }
  }
  p = p.replace(/#L\d+(-L?\d+)?$/, "").replace(/:\d+(-\d+|:\d+)?$/, "");
  return /\.(md|markdown)$/i.test(p) ? p : null;
}
