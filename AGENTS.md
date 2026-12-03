# herdr-mods: guidance for agents

This repo holds Herdr mods that XH devs share. People link or copy the mods they want and keep their own settings outside the repo. Read `docs/design.md` for the why.

Herdr's own `AGENTS.md` and `.d.ts` files in the app home (`~/.config/herdr-app`) are the API truth. Read them there.

## Hard rules

- Personal files and settings go in `user/<mod>/`, never in the mod folder.
- New settings get a default in code.
- Shared state keys, overlay names, block ids and mod-command names are a mod's public API. A rename is a breaking change, noted in the README.
- `exec` uses `on: space.machine` unless the mod is local-only by design, and the README says so.
- A remote `exec` gets a bare `PATH`. Call system tools (git, sh, python3) or absolute paths, or set `PATH` yourself.
- Local commands on Windows run inline (`powershell.exe -NoProfile -EncodedCommand`), never a `.ps1` file. Target Windows PowerShell 5.1 and keep the code ASCII.
- A helper a mod runs on another machine lives in `~/.local/share/herdr-mods/<mod>/` there by default. `bin/herdr-mods link` fills that folder; a downstream installer can too. The folder and the interpreter (for example `node`) can be set in `user/<mod>/`.
- Read files inside a mod folder with `readTextFile` or `image()`, not `fs/promises`. `fs` refuses a path that runs through a linked mod folder. It works in `user/`.
- A missing program or a failed command never breaks a mod. It shows a quiet message or hides the feature.
- Each mod has a README: what it does, what it needs (other mods, shared keys, layout block ids, programs), where it works (macOS, Linux, Windows app with remote core), how it goes in a layout (a drop-in for a shipped mod with the same block and props, or the block it needs), and the Herdr version it was last checked on.
- Mods don't ship `keys.json` changes. Editing `keys.json` freezes Herdr's default keys, so READMEs suggest keys to add by hand.
- `herdr-app check` passes before a commit. Pure helpers get node tests.
- Nothing personal in the repo.
- Herdr's own `AGENTS.md` and `.d.ts` files are the API truth. Read them; don't copy them here.

## Open

Open: look, layout, behavior, new mods, experiments. A heavy personal change becomes a personal mod under its own name, outside the repo.

## Machines without a GPU

Advice for machines without a GPU, where the CPU draws everything: large rounded surfaces cost the most, so keep big surfaces (pane headers, tab bars, sidebars) square or follow a setting. Keep animations few, since each one redraws the whole window. A mod with motion can offer a setting to turn it off.

## Installing for a developer

Ask before you install. Show the developer the core and extras lists in `README.md` and let them choose. Never install an extra they didn't pick. Then follow the README's quick start, which starts from `examples/mods.txt`.

## Editing a linked mod

Herdr does not see edits inside a linked mod folder. Run `touch -h ~/.config/herdr-app/mods/<name>` to reload the mod after an edit.

## Before a commit

- `herdr-app check mods/<name>` passes for every mod you touched.
- `node --test` passes. With no arguments it finds `tests/*.test.mjs` and the `*.test.js` files in mod folders.
- `git status` shows no `jsconfig.json` or `*.d.ts`.

## Mod README template

Each `mods/<name>/README.md` uses these headings. Leave a heading in with "None" when it does not apply.

```markdown
# <name>

## What it does

## Needs

- Mods:
- Shared keys:
- Block ids:
- Programs:

## Works on

macOS, Linux, Windows app with remote core (or a subset, and why).

## Layout

Drop-in for the shipped `<mod>` mod (same block and props), or the block and props it needs.

## Suggested keys

Keys to add to `keys.json` by hand. The mod never edits `keys.json`.

## Settings

Files in `~/.config/herdr-app/user/<name>/` and their defaults. The mod works when the folder is empty or missing.

## Checked on

Herdr <version>.
```
