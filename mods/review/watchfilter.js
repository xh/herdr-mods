// Which folder-watch wakes are worth a refresh. Pure: no herdr imports.
//
// On macOS the watch also reports git-ignored files. Herdr's own state files (shared.json, view.json, data/) live in
// its home repo, and builds write into node_modules or build/ in app repos, so without a filter the panel refreshes
// about once a second. The caller asks `git check-ignore` about `check` and refreshes only if one isn't ignored.

const GIT_NOISE = /^\.git\/(objects|logs)\/|\.lock$/;

// `paths` as watchFolder gives them (absolute). Returns { refresh: true } when the wake must refresh as is, else
// { refresh: false, check } with the root-relative paths to ask git about (empty: nothing worth a refresh).
export function watchPlan(root, paths, max = 200) {
  const base = root.endsWith("/") ? root : `${root}/`;
  if (!paths.length) return { refresh: true };
  const check = [];
  for (const path of paths) {
    if (path === root || path === base || !path.startsWith(base)) return { refresh: true };
    const rel = path.slice(base.length);
    if (rel === ".git" || rel.startsWith(".git/")) {
      // HEAD, index, refs: commits, checkouts and staging. Object and log writes come with one of those.
      if (!GIT_NOISE.test(rel)) return { refresh: true };
      continue;
    }
    check.push(rel);
  }
  if (check.length > max) return { refresh: true };
  return { refresh: false, check: [...new Set(check)] };
}

// `git check-ignore -- <check>` output and exit code: is any checked path not ignored? Exit 1 means none were
// ignored; any other failure counts as relevant so a broken check never hides a change.
export function anyRelevant(check, stdout, code) {
  if (!check.length) return false;
  if (code !== 0) return true;
  const ignored = new Set(stdout.split("\n").filter(Boolean));
  return check.some((p) => !ignored.has(p));
}
