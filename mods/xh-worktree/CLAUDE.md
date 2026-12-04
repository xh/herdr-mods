# xh-worktree

Clone of the shipped `worktree` mod. Opened as "Worktree…" from the space menu (`xh-menu`) and the + menu (`xh-new-menu`).

## The picker (action "open" or "new")

- One list for open and create, in three groups: checkouts, then "Branches without a worktree", then a row that creates the typed branch. Typing filters the first two. Matches stay first, so Enter on a partial match opens it. Arrow down to the create row.
- Branch rows: local and origin branches that no checkout has, one row per name, newest commit first, tagged "origin" when only on the remote. Before typing, only the `RECENT` (5) newest show, with "N more, type to filter". An exact name match sorts first, and replaces the create row. A branch row makes a worktree for that existing branch, through the same create path.
- On open the dialog runs `git fetch --prune origin` in the background (local: `GIT_TERMINAL_PROMPT=0`, 60s timeout), shows "fetching…" by the count, then reloads the branches. Creating waits for the fetch, so the setup script's git calls don't race it for ref locks. A repo without an origin remote skips it.
- Row order and filtering live in `rows.js` (pure), tested by `tests/xh-worktree.test.mjs`.
- Opening a checkout that already has a space selects that space. No second Claude starts there.
- "Start Claude" checkbox: new spaces start `claude`. Kept in shared `xh-worktree.claude` (default on), not localStorage, since localStorage is per props and so per space. ⌘↵ or ⌘-click does the opposite for one go.
- Trash button on each row except the main checkout. It runs the same checks as Remove (uncommitted changes, unpushed submodule commits, branch commits lost) and shows a confirm under the row, with "Also delete branch". Delete closes the checkout's space if one is open, then reloads the list.
- `{ branch }` in props skips the picker and creates at once (the shipped flow).

## Creating

- It runs hoist-ai's setup-worktree script through the `xh-worktree` helper on the space's machine. Locally that is the copy in this folder. Another machine runs its own copy, by default in `~/.local/share/herdr-mods/xh-worktree/` (`paths.js` `helperDir`; `remoteDir` in `user/xh-worktree/config.json` overrides it).
- First a dry run in the dialog. Errors and exit-3 decisions show there.
- Warnings from the dry run show in a box under the input. They are stderr lines whose first non-blank text is `WARNING:` (hoist-ai's contract). Enter again on the same branch, base and Claude choice goes on, without a second dry run. Typing, arrows or ⌘ (a flipped Claude choice) need a fresh confirm.
- The dry run gets `--claude` when Claude will start. `xh-worktree` then warns when xh@hoist-ai has no user-scope install, since project and local installs never reach a new worktree.
- Then the real run in a visible tab. It opens the new space and closes itself. The space opens through the helper's own machine's core: `hc run` with labels `herdr.space=<new id>` and `herdr.tab=<new id>`, which Herdr shows as a new space in every window connected to that core. So no window has to be reachable from the machine doing the work (a Windows app's core can't be reached from its Linux workspace). Focus comes back through a token: the dialog adds it to shared `xh-worktree.focus` (`focus.js`) and passes `--focus-token`; the helper labels the new terminal `xh.focus=<token>`; `xh-spaces` selects that space and tab and drops the token. Without `xh-spaces`, the space opens without focus. `--open --claude` makes that space start Claude. If the real run printed any warning, the tab stays open so they can be read.
- Type `name` or `name from <base>`. Checkouts go to `<parent>/<repo>-worktrees/<branch>`.
- Remote spaces: the dry run runs there over `exec { on }`, and the real run's tab goes in a space there. Both go through the login shell (`login.js` `LOGIN`: `$SHELL -ilc`, bash or zsh), so node and pnpm from a version manager are found. A helper without `--focus-token` is out of date: the dialog says so.
- A remote without the `xh-worktree` helper, a `{ folder, machine }` call with no space on that machine, and `{ argv }` keep the shipped plain `git worktree add` into `~/.herdr/worktrees/<repo>/<branch>` (`from <base>` works there too).

## Remove worktree (action "remove")

- From the space menu, for the space's own worktree. Same checks and code path as the picker's delete (`removeCheckout`).
- The delete code (`removeCheckout`, `submodules`, `lostCommits`) lives in `git.js`. The picker, Remove and stack teardown share it.
- Dev servers: `xh-server` (`@xh/hoist-cli`) runs a Hoist app's servers detached, so they outlive the space and its agents. A removed worktree would leave them running from a deleted folder, holding their ports. So `removeCheckout` stops them (`xh-server stop --dir <checkout>`) before it closes the space, and a failed stop keeps the worktree. The checks show "Its dev servers (Rsbuild, Grails) stop too." on every delete confirm. `devServers` (`git.js`) asks `xh-server status --json` through a login shell, only for a checkout with `build.gradle` and `client-app/package.json`. `hoist.js` (pure, tested by `tests/xh-worktree-hoist.test.mjs`) reads the answer. Only the stack whose root is the checkout counts: status for any other folder lists other apps' stacks, and stop would climb to an app above it. No `xh-server` on that machine means nothing to stop.
- "Also delete branch" checkbox (click or space), off by default. It runs `git branch -D` after the worktree goes. It warns first when the branch has commits on no other branch, tag or remote.

## Stacks (action "stack")

One worktree name across several repos on one machine, with a named, briefed Claude in each. Props: `{ space, action: "stack", tick?, name?, teardown? }`. `name` prefills the name field. The view is `stack.js`. Pure helpers (rows, status, lead moves, message text) are in `stack-model.js`, tested by `tests/xh-stack.test.mjs`. `main.js` hands init and render to `stack.js`.

- Entry points: a layers icon (`space-stack`) left of the sidebar `+` (hidden when the sidebar is collapsed), "Stack…" in the + menu, and "Stack…" in the space menu on git spaces. The dialog is 560 x 580. The icon opens it with nothing ticked. The two menus pass `tick: true`, which ticks that space's repo as lead.
- Machine: the machine of `space`. All repos in a stack are on that machine. The header shows it as a label.
- Rows: one per repo with a space on that machine, from shared `xh.spaceRepos`. Repos with a recent tab (`xh-tabs.recent`) come first, then the rest by name. Do not change the shape of `xh.spaceRepos`: other mods read it.
- Row status for ticked rows: "worktree exists, adopted" (plus "space open" when a space shows it), "branch exists, will check out" (plus "on origin"), or "new branch from <base>". Typing `name from <base>` sets the base for new branches only.
- Lead rule: exactly one ticked row is lead. The first ticked row starts as lead. Click the mark or press `l` to move it. Unticking the lead gives it to the first remaining ticked row.
- Names: every agent is `<stack>-<repo>`, the lead too. Claude sessions address each other by session name, so the shared stack name alone would collide.
- Brief: optional. It goes to the lead after the team introduction. With no brief the lead says it is ready and waits.
- Go: dry-runs `xh-worktree` for every ticked repo, one after another (a remote core runs at most 16 `exec`s at once). Errors show on the row and stop go. Warnings show in a box. Enter again on the same name, base, ticks and lead goes on.
- Driver: go opens one tab, "stack <name>", in the dialog's space (else any space on that machine). It runs `xh-stack.mjs` with a JSON spec, through `helperNode` (`node`, or `node` in `user/xh-worktree/config.json` on another machine). Helpers start first, the lead last, one repo at a time. See Helpers below.
- The driver also sets each worktree in the stack to build against the stack's worktrees of the packages it uses (`xh-checkouts set`), so servers, tests and type checks run against them. Apps and libraries alike: hoist-chat-kit's tests read the file too. See Helpers below.
- First messages: sent as the `task` of the new terminal. A helper's names the lead by session name only, since the lead has no address yet. The lead's lists each helper with its repo, worktree path and hc address, so it can use `hc send`. Both carry `CHECKOUTS_LINE`: worktrees build against each other's packages, `xh-checkouts show` lists the pairs, and each app worktree runs its own servers with `xh-server`. It names no pairs, since they are set after each agent starts.
- Existing agents: a reused worktree with an open space gets a new tab there. A Claude already running is left alone, never renamed or briefed.
- Close: the tab closes when everything worked and nothing warned. Otherwise it stays open.
- Resume: if a repo fails, the run stops there. Started spaces and agents stay. Close the agent tabs the failed run started, then run the same stack again. The setup script adopts finished worktrees, and each repo gets a fresh Claude. Without the close, the dialog finds tagged helpers and no lead, and blocks go (see No lead).
- Another machine needs `xh-stack.mjs` in its helper folder too. The dialog says so when it is missing ("Update herdr-mods there").
- Tags: the driver labels each agent it starts with `xh.stack=<name>`, `xh.stack.repo=<repo>` and `xh.stack.role=lead|helper` (`hc label`). A failed label prints a warning and the run goes on.
- Membership (`stackMembers`): live terminals on the stack's machine tagged with the typed name, one per repo. Stacks from before the tags have none. Then the dialog falls back to live terminals whose `xh.tab-name` label is `<name>-<repo>` for a repo in the list. Their role is unknown. A `/rename` breaks this fallback.
- Join mode: a name with members turns the dialog into "Add to stack". Member rows show "in stack · lead", "in stack · helper" or "in stack" and can't be ticked. A member whose repo has no row gets one at the end. The tagged lead is fixed. An untagged stack has no lead mark at first: member rows show "☆ lead". Click one or press `l` to pick the lead. Go says "Mark the lead first." until then. New rows have no lead mark. The brief is hidden.
- No lead: tagged members but no tagged lead means a run stopped before its lead started. Go is blocked: "Stack <name> has no lead: a run stopped early. Close its agent tabs, then run it again." Closing Claude alone is not enough: its tab stays live with the labels.
- Join go: needs at least one new repo ticked ("Tick a repo to add."). It dry-runs the new repos only. The spec adds `join: { lead: { name, repo, address }, members }`. Addresses have no `machine/` prefix. `members` lists the untagged members as `{ address, repo, role }` (`lead` for the picked lead, `helper` for the rest), so the driver tags them and the next join finds the whole stack. The tab is "stack <name> +<repo> ...". The warning confirm also covers the member list, so a changed membership needs a fresh Enter.
- Lead address: the spec carries it only when the lead is a live agent now (`agents()`). After Claude exits, its tab is a plain shell with the labels still on, and `hc send` would type the note into it. Otherwise `address` is null. New helpers get the lead's address in their first message when it is known.
- Lead note: after the new helpers start, the driver sends the lead one note with `hc send`. It lists each new helper's session name, repo, worktree path and hc address. It names the pairs the driver set among the new helpers, and asks the lead to pair them with the rest of the stack (`xh-checkouts set`, then `xh-server restart` for a running app). The driver doesn't do that part: the lead knows whether the app runs and whether the pair fits the work. If the send fails (the lead waits on a prompt, or has no address), the tab prints the note and stays open. Paste it to the lead by hand.
- Menu: "Add repo to stack…" sits after "Stack…" in the space menu when a live terminal in that space has an `xh.stack` label. It opens this dialog with `{ space, action: "stack", name }`. Only tagged stacks get the entry. For an older stack, open "Stack…" and type its name.

### Teardown

- Entry points: a red "Tear down…" button in the Stack view, and "Tear down stack…" in the space menu. The button shows when the typed name has running members, or a ticked repo has a worktree on it. The menu entry sits after "Add repo to stack…", on the same condition. It opens the dialog with `{ space, action: "stack", name, teardown: true }`, straight into the teardown view.
- Targets: for each repo in the dialog's list, its linked checkouts on branch `<name>` (`teardownTargets`, tested). A main checkout on that branch is never a target. Repos are read one at a time on a remote.
- Checks per target, as in the Worktree dialog's delete: uncommitted changes, submodule commits pushed nowhere, and commits on no other branch. The last shows only with branches on. Rows show the repo, the path and "space open". A row ticks once its checks pass. A row whose check failed shows the error and can't be ticked. Click or space toggles, up and down move. A repo whose folder is not in git, or whose worktree list can't be read, shows a line under the list.
- "Also delete branches (local)": off by default. Click it or press `b`. It runs `git branch -D <name>` after each worktree goes. Branches on origin are never touched.
- Delete (button or Enter): ticked targets in list order, one at a time, through `removeCheckout`. It checks again first and stops that row on a new risk ("It changed since this opened"). Then it stops the checkout's dev servers, closes the space (ending its agents), runs `git worktree remove` (`--force` when dirty or with submodules), then the branch delete. On a remote it waits for any repo read still running.
- Partial failures: an error stays on its row and the rest go on. The dialog closes when every ticked row worked, even with unticked rows left. Otherwise rows that worked drop out and it stays with the errors. A failed branch delete after a removed worktree (`removeCheckout` sets `st.removed`) keeps its row, unticked, with the error.
- The Stack dialog opens as a modal dialog from all its entry points, so a click beside it can't close it mid-teardown.
- Esc or Back returns to the Stack view. The Stack view reads a torn-down repo again when it is ticked.

## Helpers

The two scripts here also run outside Herdr, on whichever machine has the repos. `bin/herdr-mods link` links this folder into `~/.local/share/herdr-mods/xh-worktree/`, where another machine's dialog looks for them.

### xh-worktree

Bash. Runs hoist-ai's setup-worktree script for this mod.

- Looks for `skills/setup-worktree/scripts/provision-worktree.sh` in the user-scope xh@hoist-ai install (`installPath` from `claude plugin list --json`), then the newest plugin cache dir, then the marketplace clone, then `~/dev/hoist-ai`. `XH_PROVISION_WORKTREE` overrides. The user-scope install comes first so Herdr runs the same version as the skill in Claude sessions. The marketplace clone tracks hoist-ai's main, ahead of releases.
- `--plugin` prints the user-scope install path, or exits 1 when there is none.
- `--claude` (with or without `--open`) warns when there is no user-scope install. Claude in a new worktree would then have no xh skills.
- `--open` sends stderr through `tee` so the run stays visible. If any line starts with `WARNING:`, the terminal stays open after the new space opens.
- `--open` starts the new space's terminal with `hc run --bg --keep --no-parent --no-notify --json --cwd <path> --label herdr.space=<sp + 32 hex> --label herdr.tab=<tb + 32 hex>` on this machine's core. `--no-parent`: a space of its own, not a child of this tab, so it outlives the tab and hc never types notes about it into the tab's shell. With `--claude`, the terminal runs `$SHELL -ilc '"$@"; exec "$0" -il' $SHELL claude [-n N] [TASK]`, so the shell stays after Claude exits.
- `--focus-token T`: adds `--label xh.focus=T`, unless `--no-focus`.
- Member flags, for a driver that opens several worktrees (used by `xh-stack.mjs`, after `--open`):
  - `--name N`: with `--claude`, starts `claude -n N`.
  - `--task TEXT`: Claude's first prompt, passed as its argument.
  - `--into-space ID`: opens a tab in that space, not a new space. A `machine/` prefix is dropped: labels use ids local to the machine.
  - `--stay`: never closes this terminal or asks to close the tab.
  - `--print`: prints `<worktree path><TAB><terminal address>` on stdout.
  - `--no-focus`: leaves out the focus label, so the window doesn't move there. The driver sets it for helpers, not for the lead.
- When `hc run` fails, the script prints `xh-worktree: error: hc run failed: <its output>` on stderr and exits 1.
- Warnings follow hoist-ai's contract: one stderr line whose first non-blank text is `WARNING:`. A warning never changes the exit code.

### xh-stack.mjs

Node. Runs a stack for the Stack dialog (`stack.js`). Takes one JSON argument: `{ stack, brief, open, members: [{ repo, lead, intoSpace, args }], join? }`.

- Calls `xh-worktree --open --claude --stay --print --name <stack>-<repo> --task <message>` once per member. `XH_WORKTREE_BIN` overrides the path, for tests.
- Order: helpers first, the lead last, one at a time. The lead's message lists each helper's name, worktree path and hc address, taken from `--print`.
- Message text comes from `stack-model.js`, imported from beside this file.
- A failed member stops the run with its exit code. Agents already started stay.
- Labels: after each agent starts, it runs `hc label <address> xh.stack=<stack> xh.stack.repo=<repo> xh.stack.role=lead|helper`. The address has no `machine/` prefix, since the driver runs on the stack's machine. A failed label prints a warning with its exit code and the run goes on.
- `join: { lead: { name, repo, address }, members? }`: add repos to a running stack. First it labels each `join.members` entry (`{ address, repo, role }`, the stack's untagged members) the same way. That is labeling only: they get no message. Then every new member starts as a helper, briefed to report to `join.lead` (with its address when set). At the end the lead gets one note via `hc send <address>`, if any helper started. If `address` is null or the send fails, the note is printed and the tab stays open. The summary reads "added N helpers to <stack>".
- `XH_HC_BIN` overrides the `hc` path, for tests.
- Checkouts: after each member, it pairs the new worktree with each one made before it in this run, in both directions. `checkoutId` (`stack-model.js`, tested) decides: a worktree gets `xh-checkouts set <id> <other worktree> --dir <itself>` for each npm package it lists (dependencies, devDependencies or peerDependencies; an app's `client-app/package.json`, else the root one). `hoist-core` pairs with apps only (`build.gradle` and `client-app/package.json`), since only an app's `settings.gradle` reads the file. An app is never a library. A failure warns and the tab stays open. A `join` pairs only the new members with each other, and the lead note asks the lead to do the rest. `XH_CHECKOUTS_BIN` overrides the path, for tests.
- On success it kills its own terminal (`HC_TERMINAL_ID`), unless a member warned. Then the tab stays open.
- Needs Node 22.7 or later: `stack-model.js` loads as ESM only through module type detection.
- Run it from the login shell (`login.js` `LOGIN`), like `xh-worktree`. Tests: `tests/xh-stack-driver.test.mjs`.
