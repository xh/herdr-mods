# herdr-mods: design

Status: design approved for phase 1 (content first). Phase 2, the sync tool, gets its own design pass. See "Status and next steps" at the end.

## Why

XH devs have built a set of Herdr mods: a tab bar, an agents tree, a spaces sidebar, a code review panel, a docs reader and more. Until now they lived in one person's private config, mixed with personal files, and each copy drifted.

This repo holds a core of mods the team likes and improves together. People pick the mods they want, keep personal settings outside the repo, and stay free to make Herdr their own.

## Where mods run

| Setup | App (runs mods) | Core | How mods arrive |
|---|---|---|---|
| macOS or Linux | local | local, plus other hc machines | links from a local clone |
| Windows app, remote core | Windows | a Linux dev workspace over ssh | a downstream repo vendors this one and copies chosen mods to Windows |

Facts that shape the design:

- Mods run in the app. `exec` without `on` runs where the app runs. With `on: space.machine` it runs on the space's machine.
- `appHome()` is `~/.config/herdr-app` on every platform, `~\.config\herdr-app` on Windows.
- Mod folders can be symlinks. Herdr blocks imports from outside a mod's own folder, even through a link.
- A remote `exec` gets a bare `PATH` (`/usr/local/bin:/usr/bin`). User tools and version-manager shims are missing.
- With a Windows app and a remote core, there is no app home on the remote machine. Mod folders exist only on Windows.
- On Windows, `exec` in a local space has git but no `sh`.
- Remote cores can be older than the app's own core.
- A remote core may have no route back to the app's core (a Windows app with a Linux workspace has none). Work on the remote side that must open a space does it through its own core: `hc run` with Herdr's `herdr.space` and `herdr.tab` labels makes a new space in every window connected to that core. See `docs/superpowers/specs/2026-12-03-remote-core-design.md`.
- Helpers that need node, pnpm or other version-managed tools run through the login shell (`$SHELL -ilc`, bash or zsh).
- Locked-down Windows desktops may have only Windows PowerShell 5.1, block unsigned `.ps1` files, have no GPU, and intercept TLS, which can break a mod's `fetch`.
- Some installs lag behind the latest Herdr release.

## Goals

- Pick and choose. Nobody gets every mod: a clone installs nothing until you name the mods you want, one at a time. Each mod is a self-contained folder, with a README saying what it needs (including other mods) and where it works.
- Shared code, personal settings: updating a mod's code never touches a person's settings or files.
- Strong but light agent guidance: a few hard rules, everything else open.
- `main` changes by PR. Anyone can live on another branch for as long as it exists.
- Works on Windows with a remote core for the mods that can.

## Non-goals

- Every mod on every platform. Each mod says where it works. Fun mods can stay macOS only.
- Releases, version numbers or a package format.
- A Windows installer.

## Anti-goals

- Anything personal in the repo: photos, icon picks, hostnames, ports, tunnels, employer or client details.
- An update that silently wipes someone's settings.
- A process so heavy that people fork instead of improving the shared mod.
- Guidance so strict it kills the "make it your own" nature of Herdr.

## Repo shape

```text
herdr-mods/
├── README.md            # what's here, install (link and copy), mod index with platform marks
├── AGENTS.md            # guidance for agents customizing and contributing (CLAUDE.md points to it)
├── LICENSE              # Apache-2.0
├── bin/
│   └── herdr-mods       # link / unlink / status for chosen mods (phase 2 grows it into a sync tool)
├── mods/
│   └── <name>/          # self-contained: main.js, mod.json, assets, helper scripts, README.md, CLAUDE.md
├── examples/
│   ├── layouts/xh.json  # a full layout wiring the mods together, to clone from
│   ├── keys.md          # suggested keys, to add by hand
│   └── themes/xh.json
├── docs/
│   └── design.md
└── tests/               # node:test for pure helpers
```

- Flat `mods/<name>/`. Linking and copying stay simple.
- Mods keep their current names. Renaming would break layouts and shared state keys.
- Helper scripts and assets live in their mod's folder, found via `appHome()/mods/<name>/`. A copied mod carries its own files. Python helpers run with `-B` so no `__pycache__` lands in the mod folder and triggers a reload.
- `.gitignore` covers the files Herdr writes into mod folders (`jsconfig.json`, `*.d.ts`).

## Personal settings: `user/<mod>/`

- Each mod keeps personal files and settings in `~/.config/herdr-app/user/<mod>/`, with defaults in code.
- Click state stays in `shared()`.
- A mod must work with an empty `user/<mod>/` (first run).
- Installs and updates never touch `user/`.

## Branches

```text
main               shared; merge in directly or by PR (no branch protection for now)
feature/<topic>    anyone; try it, then merge or PR into main
user/<name>        long-lived personal branch; its owner keeps it up to date with main
```

A clone can sit on any branch or commit. A downstream repo can vendor this one as a git submodule, pinned to a commit.

## Agent guidance (`AGENTS.md`)

Hard rules:

- Personal files and settings go in `user/<mod>/`, never in the mod folder.
- New settings get a default in code.
- Shared state keys, overlay names, block ids and mod-command names are a mod's public API. A rename is a breaking change, noted in the README.
- `exec` uses `on: space.machine` unless the mod is local-only by design, and the README says so.
- A remote `exec` gets a bare `PATH`. Call system tools (git, sh, python3) or absolute paths, or set `PATH` yourself.
- Local commands on Windows run inline (`powershell.exe -NoProfile -EncodedCommand`), never a `.ps1` file. Target Windows PowerShell 5.1 and keep the code ASCII.
- A helper a mod runs on another machine lives in `~/.local/share/herdr-mods/<mod>/` there by default. `bin/herdr-mods link` fills that folder; a downstream installer can too. The folder and the interpreter (for example `node`) can be set in `user/<mod>/`.
- A missing program or a failed command never breaks a mod. It shows a quiet message or hides the feature.
- Each mod has a README: what it does, what it needs (other mods, shared keys, layout block ids, programs), where it works (macOS, Linux, Windows app with remote core), how it goes in a layout (a drop-in for a shipped mod with the same block and props, or the block it needs), and the Herdr version it was last checked on.
- Mods don't ship `keys.json` changes. Editing `keys.json` freezes Herdr's default keys, so READMEs suggest keys to add by hand.
- `herdr-app check` passes before a commit. Pure helpers get node tests.
- Nothing personal in the repo.
- Herdr's own `AGENTS.md` and `.d.ts` files are the API truth. Read them; don't copy them here.

Open: look, layout, behavior, new mods, experiments. A heavy personal change becomes a personal mod under its own name, outside the repo.

Advice for machines without a GPU, where the CPU draws everything: large rounded surfaces cost the most, so keep big surfaces (pane headers, tab bars, sidebars) square or follow a setting. Keep animations few, since each one redraws the whole window. A mod with motion can offer a setting to turn it off.

## Mods in phase 1

| Tier | Mods | Notes |
|---|---|---|
| Core | `xh-tabs`, `xh-agents`, `xh-picker`, `xh-pane`, `xh-reader` + `xh-md-picker`, `review`, spaces bundle (`xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder`, `xh-new-menu`), `xh-servers`, `xh-worktree`, `xh-chrome` + XH theme | Installed after the developer confirms; the example layout expects them. `xh-servers` needs `@xh/hoist-cli`. `xh-worktree` needs Hoist's setup-worktree and node: macOS and Linux for now |
| Extras | `xh-oracle`, `xh-moon`, `xh-sun`, `xh-photo` | opt-in only, never installed by default and not in the example layout; no portability bar; `xh-photo` is macOS only, `xh-sun` fetches the web |

Coupling to document in READMEs: shared keys `space.colors`, `xh.spaceIcons`, `xh.iconDir`, `sidebar.width`, `sidebar.collapsed`, `xh-tabs.recent`, `xh-reader.*`, `review.*`; overlays opened by name (`xh-menu` opens `xh-worktree` and `xh-icon-picker`; `xh-tabs` opens `xh-new-menu`); block id `review`; `square.js` and `icon-path.js` copied into several mods.

`review` started as John Haynes' code review panel. It is developed here from now on.

## Installing

- **Link (macOS, Linux):** clone the repo, list the mods you want, and `bin/herdr-mods link` links each into `~/.config/herdr-app/mods/`.
- **Copy (Windows app, or anywhere links don't suit):** copy whole mod folders into the app's `mods/`. Never copy or overwrite `user/`. A downstream repo can vendor this repo as a submodule pinned to a commit and copy chosen mods in its own deploy step. It also installs the helpers of mods that run them remotely into `~/.local/share/herdr-mods/<mod>/` on each remote machine.

## Phase 2: sync tool (sketch)

A status-bar mod plus a script that tracks several repos per person: this one (follow a branch, or pin a commit), a personal config repo, and any private downstream repo. Per repo: fetch, status, apply, switch branch, pin, unpin, and an optional deploy step after apply. With a remote core, the mod runs the script on the remote machine with `on:` and the deploy step locally. Logic stays in the script, so the command line can recover from a bad branch without the UI.

## Status and next steps

Decided: everything above for phase 1. A review from the Windows-app-with-remote-core side found no blockers; its points are folded in above and in the plan.

To pick this up on any machine: clone this repo, check out `feature/bootstrap`, and run `docs/plan.md` from the first unchecked task.

Next:

1. Write the build plan into `docs/plan.md`.
2. Build on `feature/bootstrap`: skeleton, `AGENTS.md`, `bin/herdr-mods`, then move mods in one at a time with personal files split out.
3. Audit the core mods: every `exec` (`on:` or local-only, bare remote `PATH`), every animation, and every API newer than the oldest Herdr version in use.
4. PR into `main`.

Left to the builder: `bin/herdr-mods` command shape and config format, whether links need `touch -h` after a checkout, the README template, branch protection settings, the order of moving mods.
