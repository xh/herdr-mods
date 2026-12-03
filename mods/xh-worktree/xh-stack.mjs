#!/usr/bin/env node
// Create one worktree per repo for a stack and start a named Claude agent in each.
// Helpers first, the lead last, one repo at a time. A failure stops the run.
// Each agent is tagged with hc labels (xh.stack, xh.stack.repo, xh.stack.role).
//
//   xh-stack.mjs '<spec JSON>'
//   spec: { stack, brief, open: string[], members: [{ repo, lead, intoSpace, args: string[] }],
//           join?: { lead: { name, repo, address | null }, members?: [{ address, repo, role }] } }
//
// With `join`, the members all join a running stack as helpers. join.members (the stack's
// untagged members) are tagged first, so the next join finds them. The new helpers are briefed
// to report to join.lead, which gets one note listing them. If the note cannot be sent, it is printed.
// Runs the xh-worktree helper beside this file per member (XH_WORKTREE_BIN overrides the path, for tests).
// XH_HC_BIN overrides the hc path (for tests).
// Each worktree is set to build against the run's worktrees of the packages it uses, with
// @xh/hoist-cli's xh-checkouts: an app against hoist-react, hoist-core and companion packages, a
// library such as hoist-chat-kit against hoist-react. A join pairs the new members with each
// other, and its note asks the lead to pair them with the rest. XH_CHECKOUTS_BIN overrides it (for tests).
// Run from a login shell (zsh -ilc) so node and the tools xh-worktree needs are on PATH.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sessionName, helperMessage, leadMessage, joinMessage, bareAddress, checkoutId } from "./stack-model.js";

const here = dirname(fileURLToPath(import.meta.url));
const bin = process.env.XH_WORKTREE_BIN || join(here, "xh-worktree");
const hcBin = process.env.XH_HC_BIN || "hc";
const checkoutsBin = process.env.XH_CHECKOUTS_BIN || "xh-checkouts";

const readJson = (path) => {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
};
// What a worktree offers and uses, for checkoutId (stack-model.js).
function describe(repo, dir) {
  const app = existsSync(join(dir, "build.gradle")) && existsSync(join(dir, "client-app", "package.json"));
  const pkg = readJson(join(dir, app ? "client-app" : "", "package.json")) ?? {};
  const uses = [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies].flatMap((d) => Object.keys(d ?? {}));
  return { repo, path: dir, app, gradle: existsSync(join(dir, "build.gradle")), name: app ? null : (pkg.name ?? null), uses };
}

// Run xh-checkouts set. Resolves with its exit code and last stderr line.
function setCheckout(app, id, dir) {
  return new Promise((res) => {
    let err = "";
    const child = spawn(checkoutsBin, ["set", id, dir, "--dir", app], { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => res({ code: 127, why: e.message }));
    child.on("close", (c) => res({ code: c ?? 1, why: err.trim().split("\n").pop()?.replace(/^xh-checkouts: /, "") ?? "" }));
  });
}

// Run hc quietly. Resolves with the exit code (127 if it cannot start).
function hc(args) {
  return new Promise((res) => {
    spawn(hcBin, args, { stdio: "ignore" }).on("close", (c) => res(c ?? 1)).on("error", () => res(127));
  });
}

function runMember(argv) {
  return new Promise((resolve) => {
    const child = spawn(bin, argv, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => {
      process.stderr.write(d);
      err += d;
    });
    child.on("error", (e) => {
      process.stderr.write(`xh-stack: cannot run ${bin}: ${e.message}\n`);
      resolve({ code: 127, line: "", warned: false });
    });
    child.on("close", (code) => {
      const line = out.trim().split("\n").pop() ?? "";
      resolve({ code: code ?? 1, line, warned: /^\s*WARNING:/m.test(err) });
    });
  });
}

async function main() {
  let spec;
  try {
    spec = JSON.parse(process.argv[2] ?? "");
  } catch {
    console.error("xh-stack: usage: xh-stack.mjs '<spec JSON>'");
    return 2;
  }
  const { stack, brief, open = [], join: joinSpec } = spec;
  // When joining, every member is a helper and the lead is the existing one.
  const members = (spec.members ?? []).map((m) => (joinSpec ? { ...m, lead: false } : m));
  const lead = members.find((m) => m.lead);
  const ordered = [...members.filter((m) => !m.lead), ...(lead ? [lead] : [])];
  // A joining helper also gets the lead's hc terminal, when the dialog found the lead live.
  const leadInfo = joinSpec
    ? { ...joinSpec.lead, address: bareAddress(joinSpec.lead.address) || null }
    : lead && { name: sessionName(stack, lead.repo), repo: lead.repo };
  const helpers = [];
  const made = [];
  const paired = [];
  let warned = false;

  // Tag the running stack's untagged members. Labels only: they are not briefed again.
  for (const x of joinSpec?.members ?? []) {
    const addr = bareAddress(x.address);
    const tag = addr ? await hc(["label", addr, `xh.stack=${stack}`, `xh.stack.repo=${x.repo}`, `xh.stack.role=${x.role}`]) : null;
    if (tag !== 0) {
      console.error(`  WARNING: could not tag ${x.repo} (${tag === null ? "no address" : `exit ${tag}`})`);
      warned = true;
    }
  }

  for (const m of ordered) {
    const name = sessionName(stack, m.repo);
    console.log(`==> xh-stack: ${m.repo} (${m.lead ? "lead" : "helper"})`);
    const task = m.lead
      ? leadMessage({ stack, repo: m.repo, helpers, brief })
      : helperMessage({ stack, repo: m.repo, lead: leadInfo ?? { name: "(none)", repo: "" } });
    const argv = ["--open", "--claude", "--stay", "--print", "--name", name, "--task", task];
    // Helpers must not take focus while the run goes on. The lead ends on screen.
    if (!m.lead) argv.push("--no-focus");
    if (m.intoSpace) argv.push("--into-space", m.intoSpace);
    argv.push(...open, ...m.args);
    const r = await runMember(argv);
    warned ||= r.warned;
    const [path, address] = r.line.split("\t");
    if (r.code !== 0 || !path || !address) {
      console.error(`\nxh-stack: ${m.repo} failed (exit ${r.code}). Agents already started stay running.`);
      console.error("Fix the problem. Running the same stack again resumes from the worktrees that exist.");
      return r.code || 1;
    }
    const addr = bareAddress(address);
    const role = m.lead ? "lead" : "helper";
    const tag = await hc(["label", addr, `xh.stack=${stack}`, `xh.stack.repo=${m.repo}`, `xh.stack.role=${role}`]);
    if (tag !== 0) {
      console.error(`  WARNING: could not tag ${m.repo} (exit ${tag})`);
      warned = true;
    }
    if (!m.lead) helpers.push({ name, repo: m.repo, path, address: addr });

    // Pair the new worktree with each made before it, both ways: an app or a library builds
    // against the stack's worktree of each package it uses.
    const now = describe(m.repo, path);
    for (const other of made) {
      for (const [user, lib] of [[now, other], [other, now]]) {
        const id = checkoutId(user, lib);
        if (!id) continue;
        const r = await setCheckout(user.path, id, lib.path);
        if (r.code === 0) {
          console.log(`  ${user.repo} builds against ${lib.repo}`);
          paired.push({ user: user.repo, lib: lib.repo });
        } else {
          console.error(`  WARNING: ${user.repo} could not build against ${lib.repo}: ${r.why || `exit ${r.code}`}`);
          warned = true;
        }
      }
    }
    made.push(now);
  }

  if (joinSpec && helpers.length) {
    const note = joinMessage({ stack, helpers, paired });
    const target = bareAddress(joinSpec.lead.address);
    const sent = target ? await hc(["send", target, note]) : null;
    if (sent !== 0) {
      warned = true;
      const why = sent === null ? "" : ` (exit ${sent})`;
      console.log(`\nCould not message the lead ${joinSpec.lead.name}${why}. Paste this note to it:\n\n${note}`);
    }
  }

  const n = ordered.length;
  if (joinSpec) console.log(`\nxh-stack: added ${n} helper${n === 1 ? "" : "s"} to ${stack}.`);
  else console.log(`\nxh-stack: ${stack} is up with ${n} agent${n === 1 ? "" : "s"}.`);
  if (!warned && process.env.HC_TERMINAL_ID) {
    await hc(["kill", process.env.HC_TERMINAL_ID]);
  } else if (warned) {
    console.log("There were warnings above. This tab stays open so you can read them.");
  }
  return 0;
}

process.exitCode = await main();
