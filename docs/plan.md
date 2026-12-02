# herdr-mods phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fill this repo with the phase 1 mods, a link tool and agent guidance, then switch the maintainer's own Macs over to it.

**Architecture:** Mods move one bundle at a time from the maintainer's private config repo (`~/.config/herdr-app`, the source) into `mods/<name>/` here. Personal data moves to `~/.config/herdr-app/user/<mod>/`. `bin/herdr-mods` links chosen mods from a clone into the app's `mods/`. The source window keeps working after every task, because nothing in the app home changes until Task 9.

**Tech Stack:** Herdr mods (JavaScript, gpui-kit), bash for `bin/herdr-mods`, `node --test` for tests.

**Spec:** `docs/design.md`

## Global Constraints

- Herdr app 0.1.18. Each mod README records "Checked on Herdr 0.1.18". Remote cores can be older than 0.1.23: don't rely on core features newer than 0.1.20 in remote calls.
- Mods keep their current names, shared state keys, overlay names and block ids.
- Personal files go in `~/.config/herdr-app/user/<mod>/`, never in a mod folder. A mod works with that folder empty or missing.
- Nothing personal in the repo. Before every commit, run the deny check (Task 1) and get no output.
- No em dashes anywhere. Plain, short, active sentences.
- `herdr-app check <mod folder>` passes for every mod a task touches.
- Work on `feature/bootstrap`. Commit and push at the end of each task.
- Never stop or restart the Herdr app or core.

## Review Focus

1. **A real folder where a link should go.** `bin/herdr-mods link` must never delete or replace a real folder. It reports it and moves on. Test: `link refuses a real folder`.
2. **First run with no `user/` folder.** `xh-spaces` must read a missing file as empty and create `user/xh-spaces/` on first save. Test in Task 5.
3. **Assets referenced across mods.** A mod that draws another mod's icon breaks when that mod isn't installed. Each such reference is either copied in or listed as a dependency in the README. Check: the grep in Task 8.
4. **Herdr-written files landing in the clone.** Linking puts `jsconfig.json` and `*.d.ts` into the clone. `.gitignore` must keep them out. Check: `git status` after `herdr-app check` shows nothing new.
5. **A stale link after a mod is removed from the list.** `link` removes links into this clone that the list no longer names, and only those. Test: `link prunes unlisted links into the clone`.

---

### Task 1: Skeleton, guidance and the deny check

**Files:**
- Create: `.gitignore`, `AGENTS.md`, `CLAUDE.md`, `README.md`, `tests/.gitkeep`
- Create (local, never committed): `~/.config/herdr-app/user/herdr-mods/deny.txt`

- [ ] **Step 1:** Write `.gitignore`: `jsconfig.json`, `*.d.ts`, `.cache/`, `__pycache__/`, `.DS_Store`, `node_modules/`.
- [ ] **Step 2:** Write `AGENTS.md` from the design's "Agent guidance" section: the hard rules word for word, the "Open" paragraph, the animation advice. Add a "Mod README" template with these headings: what it does, needs (mods, shared keys, block ids, programs), works on, layout (drop-in for which shipped mod, or the block and props it needs), suggested keys, settings (`user/<mod>/` files and their defaults), checked on.
- [ ] **Step 3:** Write `CLAUDE.md` as one line: `Read AGENTS.md.`
- [ ] **Step 4:** Write `README.md`: one paragraph on what the repo is, the install section from the design ("Link" and "Copy"), and an empty mod index table (mod, what it does, works on). Later tasks add rows.
- [ ] **Step 5:** `deny.txt` exists already: the maintainer's client names, one per line. It stays in the private config repo only. The check matches whole words, ignoring case.
- [ ] **Step 6:** Run the deny check: `grep -rniwF -f ~/.config/herdr-app/user/herdr-mods/deny.txt --exclude-dir=.git .`. Expected: no output.
- [ ] **Step 7:** Commit and push: `Add the repo skeleton and agent guidance`.

### Task 2: `bin/herdr-mods`

**Files:**
- Create: `bin/herdr-mods` (bash, executable)
- Test: `tests/herdr-mods.test.mjs`

**Interfaces:**
- Produces: `bin/herdr-mods link | unlink <name> | status`. App home is `$HERDR_APP_HOME`, else `~/.config/herdr-app`. The list is `<app home>/user/herdr-mods/mods.txt`: one mod name per line, `#` comments and blank lines ignored. The clone is the script's own repo (`$(dirname "$0")/..`, resolved).
- `link`: for each listed name, if `mods/<name>` is missing, create a symlink to `<clone>/mods/<name>`. If it is already that link, leave it. If it is a real folder or a link elsewhere, print `skip <name>: <reason>` and go on. A listed name with no folder in the clone prints `unknown <name>`. Then remove any link in `<app home>/mods/` that points into the clone and is not listed. Exit 0, or 1 if anything was skipped or unknown.
- `unlink <name>`: remove that link only if it points into the clone.
- `link` also makes `~/.local/share/herdr-mods/<name>` a link to `<clone>/mods/<name>` for each linked mod, and prunes the same way. Remote helpers are found there.
- `status`: one line per mod in the clone: `linked`, `listed, not linked`, `blocked (folder)`, or `available`.

- [ ] **Step 1: Write the failing tests.** Each test makes a temp app home and runs the script with `HERDR_APP_HOME` set.

```js
test("link creates links for listed mods")            // mods.txt "xh-tabs" -> mods/xh-tabs is a symlink to <clone>/mods/xh-tabs
test("link refuses a real folder")                     // real mods/xh-tabs dir stays, output has "skip xh-tabs", exit 1
test("link prunes unlisted links into the clone")      // link xh-tabs, remove it from mods.txt, link again -> link gone
test("link leaves links elsewhere alone")              // mods/other -> /tmp/x survives link
test("link reports unknown names")                     // mods.txt "nope" -> "unknown nope", exit 1
test("link works with no mods.txt")                    // prints a hint naming the path, exit 0, creates nothing
test("link fills ~/.local/share/herdr-mods")           // with HOME set to a temp dir: share/herdr-mods/xh-tabs -> <clone>/mods/xh-tabs
test("unlink removes only links into the clone")
test("status lists every mod in the clone with its state")
```

- [ ] **Step 2:** Run `node --test tests/herdr-mods.test.mjs`. Expected: FAIL, script missing.
- [ ] **Step 3:** Write `bin/herdr-mods`. Bash only, no jq or node. Resolve link targets with `readlink`, and compare against the clone's absolute path.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Add a "Link" usage block to `README.md`. Deny check. Commit and push: `Add bin/herdr-mods to link chosen mods`.

### Task 3: Moving a mod (procedure used by Tasks 4 to 9)

This is not a task to run on its own. Each move task follows it for every mod it names.

1. Copy `~/.config/herdr-app/mods/<name>/` to `mods/<name>/`, leaving out `jsconfig.json`, `*.d.ts` and hidden files. Copy the mod's tests from the source `tests/` into `tests/`, unchanged except for paths.
2. Rewrite the mod's `CLAUDE.md`, if it has one, for a reader who is not the maintainer. Keep behavior, design decisions and gotchas. Drop machine names, personal setup and history.
3. Write `mods/<name>/README.md` from the AGENTS.md template.
4. Add the mod's row to the README index.
5. Run `herdr-app check mods/<name>` on the clone's folder. Expected: exit 0.
6. Run `node --test tests/` and the deny check. Expected: PASS and no output.

### Task 4: Tabs, picker and pane header

**Mods:** `xh-tabs`, `xh-picker`, `xh-pane`.

- [ ] **Step 1:** Move each mod (Task 3).
- [ ] **Step 2:** The READMEs list the shipped Herdr assets they draw (`mods/workspace-chrome/`, `mods/changes/`, `mods/files/`, `mods/pane/`) under "needs: Herdr's shipped mods". `xh-tabs` lists `review` and `xh-new-menu` as optional, and the shared key `xh-tabs.recent` as public API.
- [ ] **Step 3:** Commit and push: `Add xh-tabs, xh-picker and xh-pane`.

### Task 5: Spaces bundle with personal files split out

**Mods:** `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder`, `xh-new-menu`.
**Modify:** `mods/xh-spaces/main.js` (the `ICONS` and `GROUPS` constants and `saveSynced`), comments that name the old paths in `xh-icon-picker` and `xh-group-picker`.
**Test:** `tests/xh-spaces-groups.test.mjs` (moved), plus new tests below.

**Interfaces:**
- Produces: `user/xh-spaces/space-icons.json` and `user/xh-spaces/space-groups.json`, same JSON as today's files.

- [ ] **Step 1:** Move each mod (Task 3). Leave out `space-icons.json` and `space-groups.json`.
- [ ] **Step 2: Write the failing tests** for any pure helper you extract for the paths, for example `syncedPath(key)` returning `user/xh-spaces/space-icons.json`.
- [ ] **Step 3:** Change `ICONS` to `user/xh-spaces/space-icons.json` and `GROUPS` to `user/xh-spaces/space-groups.json`. Before the first write, `fs.mkdir(\`${appHome()}/user/xh-spaces\`, { recursive: true })` (from `fs/promises`, as `xh-photo` does). A missing file already reads as empty: keep that.
- [ ] **Step 4:** Run the tests and `herdr-app check` for all six. Expected: PASS.
- [ ] **Step 5:** README for `xh-spaces` documents both files and the shared keys `space.colors`, `xh.spaceIcons`, `xh.spaceGroups`, `sidebar.width`, `sidebar.collapsed`. The bundle's READMEs say the six mods go together.
- [ ] **Step 6:** Commit and push: `Add the spaces bundle with personal files in user/`.

### Task 6: Docs reader and review panel

**Mods:** `xh-reader`, `xh-md-picker`, `review`.
**Tests:** `tests/xh-md.test.mjs`, `tests/xh-reader-link.test.mjs`, `tests/xh-reader-review.test.mjs`, and `review`'s own `*.test.js`, which stay in its folder.

John Haynes agrees to `review` shipping under Apache-2.0 (confirmed by the maintainer, 2026-12-02).

- [ ] **Step 1:** Move each mod (Task 3). Keep the license files for vendored code (`vendor/marked.LICENSE.md`, `icons/LUCIDE-LICENSE.txt`).
- [ ] **Step 2:** The `review` README credits John Haynes as its original author.
- [ ] **Step 3:** Run `node --test tests/ mods/review/`. Expected: PASS.
- [ ] **Step 4:** Commit and push: `Add the docs reader and the review panel`.

### Task 7: Agents tree and servers

**Mods:** `xh-agents`, `xh-servers`.
**Modify:** `mods/xh-agents/square.js` (the `mods/xh-servers/inline-*.svg` path), `mods/xh-servers/main.js` (the two `themes/xh/xh-mark.svg` references).
**Test:** `tests/xh-servers.test.mjs` (moved).

- [ ] **Step 1:** Move each mod (Task 3).
- [ ] **Step 2:** Copy `inline-6.svg`, `inline-7.svg` and `inline-8.svg` into `mods/xh-agents/`, and point `xh-agents/square.js` at `mods/xh-agents/`. Copy `xh-mark.svg` into `mods/xh-servers/` and point both references there.
- [ ] **Step 3:** The `xh-servers` README says it needs `@xh/hoist-cli` (`xh-server` and `xh-checkouts` on `PATH`). The `xh-agents` README lists the shared key `xh-servers` and `xh-icon-picker` icons as optional.
- [ ] **Step 4:** Run the tests and checks. Commit and push: `Add xh-agents and xh-servers`.

### Task 8: Worktree dialog with its helpers

**Mod:** `xh-worktree`.
**Move:** source `bin/xh-worktree` to `mods/xh-worktree/xh-worktree`, and `bin/xh-stack.mjs` to `mods/xh-worktree/xh-stack.mjs`.
**Modify:** `mods/xh-worktree/main.js:149` and `mods/xh-worktree/stack.js:106-111, 254`.
**Tests:** `tests/xh-worktree.test.mjs`, `tests/xh-worktree-bin.test.mjs`, `tests/xh-stack.test.mjs`, `tests/xh-stack-driver.test.mjs` (moved, paths updated).

**Interfaces:**
- Produces: `helperDir(on, userHome, config)`. It returns `${appHome()}/mods/xh-worktree` locally. On another machine it returns `config.remoteDir` with a leading `~` expanded to `userHome`, defaulting to `${userHome}/.local/share/herdr-mods/xh-worktree`. `helperNode(on, config)` returns `config.node` on another machine, else `"node"`. `config` is `user/xh-worktree/config.json`, read with `readTextFile`, `{}` when missing.

- [ ] **Step 1: Write the failing tests** for `helperDir`: local, remote default, remote with `remoteDir: "~/tools/xh-worktree"`. For `helperNode`: default `node`, and `config.node: "/opt/node/bin/node"` used on a remote machine.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Move the files and implement `helperDir` in a pure module (`mods/xh-worktree/paths.js`). Use them in `main.js` and `stack.js`, running `xh-stack.mjs` with `helperNode`. The stale message at `stack.js:254` becomes `xh-stack.mjs on ${this.on} is out of date. Update herdr-mods there.`
- [ ] **Step 4:** Run all four test files and `herdr-app check`. Expected: PASS.
- [ ] **Step 5:** README: needs Hoist's setup-worktree and node, works on macOS and Linux, settings `remoteDir` and `node`.
- [ ] **Step 6:** Grep for cross-mod asset references: `grep -rnoE "mods/[a-z0-9-]+/" mods/ | grep -v "mods/\([^/]*\)/.*mods/\1/"`. Every hit names a shipped Herdr mod or a dependency listed in that README. Fix any other.
- [ ] **Step 7:** Commit and push: `Add xh-worktree with its helper scripts`.

### Task 9: Extras and examples

**Mods:** `xh-chrome`, `xh-moon`, `xh-oracle`, `xh-sun`, `xh-photo`.
**Create:** `examples/layouts/xh.json`, `examples/themes/xh.json`, `examples/keys.md`.
**Modify:** `mods/xh-chrome/main.js:37` (mark path), `mods/xh-sun/main.js:7,91` (location path).
**Test:** `tests/xh-moon.test.mjs` (moved).

- [ ] **Step 1:** Move each mod (Task 3). Copy `themes/xh/xh-mark.svg` into `mods/xh-chrome/` and point `main.js:37` at it.
- [ ] **Step 2:** In `xh-sun/main.js:28`, reword the comment so the deny check passes, for example "the sun never sets or never rises". `xh-sun` reads `user/xh-sun/location.json` in place of its mod folder. The README documents the file and the built-in default.
- [ ] **Step 3:** `xh-photo` README: macOS only (`sips`), photo folder set by the layout block's `props.folder`.
- [ ] **Step 4:** Copy the source `layouts/xh.json` and `themes/xh.json` into `examples/`. Remove anything personal from the layout (photo folder props, machine names). `examples/keys.md` lists the keys the mods suggest, as a table to add by hand.
- [ ] **Step 5:** Run the tests, checks and deny check. Commit and push: `Add the extras and example layout`.

### Task 10: Audit for the Windows app with a remote core

**Modify:** each mod's README "Works on" line.

- [ ] **Step 1:** List every `exec` call: `grep -rn "exec(" mods/`. For each, note whether it passes `on:` and which program it runs. A remote call to anything but a system tool (git, sh, test, python3) gets an absolute path, or the README says so.
- [ ] **Step 2:** List every animation: `grep -rnE "\.spin\(|\.frames\(|\.loop\(|\.transition\(" mods/`. Note them in the README under "works on".
- [ ] **Step 3:** For local `exec` calls, a missing program (no `sh` on Windows) must fail softly: the panel keeps working and shows a quiet message. Fix any that throw into render.
- [ ] **Step 4:** List large rounded surfaces: `grep -rnE "\.rounded\(" mods/`. Keep pane headers, tab bars and sidebars square, or note the cost in the README.
- [ ] **Step 5:** `xh-sun`'s `fetch` must fail softly when TLS interception blocks it.
- [ ] **Step 6:** Set each README's "Works on" and "Layout" from the steps above: macOS, Linux, Windows app with remote core, or a subset; drop-in for which shipped mod, or the block it needs.
- [ ] **Step 7:** Commit and push: `Record where each mod works`.

### Task 11: Switch the first Mac

All changes here are in the private config repo (`~/.config/herdr-app`), except Step 6.

- [ ] **Step 1:** Run `bin/xh-sync status --fetch` there. Expected: in step.
- [ ] **Step 2:** Write `user/herdr-mods/mods.txt` with every moved mod. `git mv` the personal files to `user/xh-spaces/space-icons.json` and `user/xh-spaces/space-groups.json`. Move `mods/xh-sun/location.json` to `user/xh-sun/` if it exists.
- [ ] **Step 3:** In one shell command, remove each moved mod folder from the config repo (`git rm -r -q mods/<name>`) and run `~/dev/herdr-mods/bin/herdr-mods link`. Then add `/mods/<name>` for each linked mod to the config repo's `.gitignore`, without a trailing slash, since they are links.
- [ ] **Step 4:** Remove the moved tests and `bin/xh-worktree` and `bin/xh-stack.mjs` from the config repo. `bin/xh-setup` runs `~/dev/herdr-mods/bin/herdr-mods link` when the clone exists. `bin/xh-sync pull` also runs `git -C ~/dev/herdr-mods pull --ff-only` and then `link`.
- [ ] **Step 5:** Verify: `herdr-app status` shows no mod errors, `herdr-app shot` looks the same as before, and `bin/herdr-mods status` shows every listed mod `linked`. Edit a moved mod's file in the clone and confirm the window reloads it. If it doesn't, note in the README that a link may need `touch -h` after a checkout.
- [ ] **Step 6:** Update the config repo's `CLAUDE.md` mod index to point at the clone. Commit and push the config repo.
- [ ] **Step 7:** The herdr-mods clone switches to a `user/<name>` branch for day-to-day edits. `feature/bootstrap` still goes to `main` by PR.

### Task 12: Switch the second Mac, then PR

- [ ] **Step 1:** On the second Mac, clone the repo to `~/dev/herdr-mods` first, then run `bin/xh-sync pull`, which removes the old folders and links the new ones. Verify as in Task 11 Step 5.
- [ ] **Step 2:** Open a PR from `feature/bootstrap` into `main`. The body says what's in it and links `docs/design.md`.
- [ ] **Step 3:** After merge, turn on branch protection for `main`: require a pull request, no required reviews.

## After this plan

- The client stack vendors this repo as a submodule pinned to the merge commit and wraps chosen mods as packs. Its Linux build needs two small changes there: follow symlinked pack folders, and run `git submodule update` after its pull.
- Phase 2, the sync tool, gets its own design.
