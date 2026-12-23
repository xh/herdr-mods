// Hoist dev servers: a status-bar indicator for the current space's app, a popup with
// stop / restart / start for every running stack, and a Checkouts dialog per stack. All data and
// actions go through @xh/hoist-cli's xh-server and xh-checkouts (see cli.js), the same commands
// agents use. Shared "xh-servers" holds the last `xh-server status --all --json`, which xh-agents
// reads too.
//
// Checkouts: an app builds against the local checkouts its xh-checkouts.local.json lists
// (hoist-react, hoist-core, companion packages). A process that started with any of them gets a
// split square, its lower-right half darker. The popup's Checkouts chip opens a dialog that lists
// the file and edits it. A running process keeps what it started with until a restart.

import { View, div, image } from "gpui-kit";
import { square } from "./square.js";
import { stacksToShow, isInline, inRecord, needsRestart, crashed, lanUrls, procOf, HOIST_LIBS, PROCS } from "./servers.js";
import { cli, cliEnv, why } from "./cli.js";
import { h_flex, v_flex } from "gpui-base";
import { spaces, focused, theme, exec, home, appHome, shared, setShared, openOverlay, closeOverlay, props, notify, readTextFile, window } from "herdr";

const TITLE = { rsbuild: "Rsbuild", grails: "Grails" };
const title = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
// XH: a process's tags (External, LAN, Agent login) go on a line under its row, so they never push the
// row's buttons out of the popup.
const hasTags = (s, p) => Boolean(s[p].external || s[p].agentLogin || (p === "rsbuild" && lanUrls(s)));
const TAG_LINE = 22; // the tag line's 18px plus the card's 4px gap
const activeSpace = () => spaces().find(s => s.active);
// XH: the stacks shown are the focused space's machine's (null: this computer), for the folder of
// its focused terminal, else where the space started. A remote space's servers run there.
const machineNow = () => activeSpace()?.machine ?? null;
function folderNow() {
  const s = activeSpace(), f = focused();
  return (f?.cwd && f.space === s?.id ? f.cwd : null) ?? s?.folder ?? null;
}
// Paths as ~ against the home of the machine they are on.
const tilde = (path, h = home()) => (path && h && path.startsWith(h + "/") ? "~" + path.slice(h.length) : path);
const at = (c, h) => `${tilde(c.path, h)}${c.branch ? ` (${c.branch})` : ""}`;
// XH: Hoist's dev URLs. Opened on this computer, at localhost, or at user/xh-servers/config.json's
// hosts[machine] for a remote one (a forwarded port needs nothing).
function openUrl(url) {
  const p = window()?.platform;
  const [cmd, args] = p === "windows" ? ["explorer.exe", [url]] : p === "linux" ? ["xdg-open", [url]] : ["open", [url]];
  exec(cmd, args).catch(() => {});
}
const CONFIG = "user/xh-servers/config.json";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const norm = (path) => (path ?? "").replace(/\/+$/, "");

// A process's status square (see square.js): dim ring stopped, red after a crash, pulsing
// starting, green running, pulsing dim while stopping.
function dot(t, e, size = 8, inline = false) {
  if (e.state === "stopped") return crashed(e) ? square(t.blocked, size) : square(null, size, { ring: t.dim });
  if (e.state === "stopping") return square(t.dim, size, { pulse: true });
  return square(e.state === "running" ? t.done : t.working, size, { inline, pulse: e.state === "starting" });
}

const STATE_TEXT = { running: "Running", starting: "Starting", stopping: "Stopping", stopped: "Not Running" };
const BUSY_TEXT = { start: "Starting…", stop: "Stopping…", restart: "Restarting…" };

export default class XhServers extends View {
  init(_props, cx) {
    // bar (the status bar), popup (all stacks) or checkouts (one stack's dialog, props.checkouts = its root).
    this.dialog = props()?.checkouts ?? null;
    this.mode = this.dialog ? "checkouts" : props()?.popup || props()?.overlay ? "popup" : "bar";
    this.busy = {};
    this.config = {};
    cx.spawn(async () => {
      try { this.config = JSON.parse((await readTextFile(`${appHome()}/${CONFIG}`)) ?? "{}") ?? {}; } catch { this.config = {}; }
    });
    this.refresh(cx);
    // Poll faster while anything is starting or an action is underway.
    cx.timer.every(2000, (cx) => {
      const data = shared("xh-servers");
      const fast = Object.keys(this.busy).length || stacksToShow(data).some(s => PROCS.some(p => s[p].state === "starting"));
      this.tick = (this.tick ?? 0) + 1;
      if (this.mode !== "bar" || fast || this.tick % 3 === 0) this.refresh(cx);
    });
  }

  // The machine this copy acts on: the dialog's own, else the one the shared status came from.
  machine() {
    return this.dialog ? (props()?.machine ?? null) : (shared("xh-servers")?.machine ?? null);
  }

  // The bar and popup share `status --all` for the current space. The dialog keeps its own stack,
  // so it still shows once nothing in that stack runs.
  async fetchStatus() {
    const on = this.dialog ? this.machine() : machineNow();
    const folder = this.dialog ?? folderNow();
    const args = ["status", ...(this.dialog ? [] : ["--all"]), "--json", ...(folder ? ["--dir", folder] : [])];
    let data, h = null;
    // XH: a local space on Windows has no Hoist toolchain (no sh, no node): nothing to show.
    if (!on && window()?.platform === "windows") data = { stacks: [] };
    else {
      try {
        h = (await cliEnv(this, on)).home;
        const r = await cli(this, "xh-server", args, 20000, on);
        data = JSON.parse(r.stdout || "{}");
        // The old Python xh-server answers with client/server: @xh/hoist-cli is not installed yet.
        if (data.version !== 1 || (data.stacks ?? []).some(s => !s.rsbuild)) throw new Error("not @xh/hoist-cli");
      } catch (e) {
        data = { stacks: [], error: `${e.message ?? e}` };
      }
    }
    data = { ...data, machine: on, home: h };
    if (this.dialog) this.data = data;
    else setShared("xh-servers", { ...data, folder, at: Date.now() });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      await this.fetchStatus();
      this.loading = false;
      cx.notify();
    });
  }

  // Run a command for one stack, toast its failure, then fetch status again.
  run(cx, key, label, cmd, args, timeout) {
    this.busy[key] = label;
    const on = this.machine();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await cli(this, cmd, args, timeout, on);
        if (r.code !== 0) notify({ title: `${cmd} ${args[0]} failed`, body: why(r), level: "error" });
        else await this.fetchStatus();
      } catch (e) {
        notify({ title: `${cmd} ${args[0]} failed`, body: `${e.message ?? e}`, level: "error" });
      }
      delete this.busy[key];
      cx.notify();
    });
  }

  // proc is rsbuild, grails or both.
  act(cx, s, action, proc) {
    const args = [action, ...(proc === "both" ? [] : [proc]), "--dir", s.root];
    this.run(cx, `${s.root}|${proc}`, action, "xh-server", args, 90000);
  }

  // op is set (with the default path) or remove.
  editCheckout(cx, s, op, id) {
    this.run(cx, `${s.root}|co|${id}`, op, "xh-checkouts", [op, id, "--dir", s.root], 30000);
  }

  render(cx) {
    const t = theme();
    if (this.mode === "checkouts") return this.renderCheckouts(t, this.data?.stacks?.[0] ?? null);
    const data = shared("xh-servers");
    this.home = data?.home ?? null;
    // The space, its machine or the focused folder changed since the last status: fetch again.
    if (data && (data.folder !== folderNow() || (data.machine ?? null) !== machineNow()) && !this.loading) this.refresh(cx);
    return this.mode === "popup" ? this.renderPopup(t, data) : this.renderBar(t, data);
  }

  // ---- Status bar ---------------------------------------------------------------------------

  renderBar(t, data) {
    const list = stacksToShow(data);
    const mine = list[0]?.root === data?.root ? list[0] : null;
    const others = mine ? list.slice(1) : list;
    const proc = (s, p) => h_flex().gap(5).items_center().child(dot(t, s[p], 8, isInline(s, p))).child(TITLE[p]);
    // XH: anyone on the network can reach a LAN server, so the bar says so too.
    const lan = (s) => lanUrls(s) && div().id(`${s.root}-bar-lan`).flex_none().px(4).rounded(3).bg(t.accent + "26")
      .text_size(9.5).text_color(t.accent).child("LAN").tooltip(["On the local network:", ...lanUrls(s)].join("\n"));
    const root = h_flex().id("xh-servers").size_full().px(14).gap(14).items_center().justify_end()
      .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .cursor_pointer().hover(s => s.text_color(t.foreground))
      .on_click(() => openOverlay({
        mod: "xh-servers", kind: "popup", width: 460,
        height: 44 + Math.max(1, list.length) * 116 + list.reduce((n, s) => n + PROCS.filter(p => hasTags(s, p)).length, 0) * TAG_LINE,
        props: { popup: true }
      }));
    if (data?.error) {
      return root.child(div().id("xh-servers-error").text_color(t.blocked).child("xh-server unavailable")
        .tooltip(`${data.error}. Install @xh/hoist-cli${data.machine ? ` on ${data.machine}` : ""}, with xh-server and xh-checkouts on its login shell's PATH or in ~/.local/bin.`));
    }
    if (!list.length) return root.child(div().text_color(t.dim).child("No Servers"));
    return root
      .when(Boolean(mine), el => el.child(h_flex().flex_none().gap(14).items_center()
        .child(div().text_color(t.foreground).child(title(mine.app)))
        .child(proc(mine, "rsbuild").when(Boolean(lan(mine)), e => e.child(lan(mine)))).child(proc(mine, "grails"))))
      // XH: with more stacks than fit, the others get cut off, never this space's own.
      .child(h_flex().min_w(0).gap(14).items_center().overflow_hidden().children(others.map(s => h_flex().flex_none().gap(4).items_center()
        .child(div().pr(2).child(title(s.app)))
        .child(dot(t, s.rsbuild, 7, isInline(s, "rsbuild"))).child(dot(t, s.grails, 7, isInline(s, "grails")))
        .when(Boolean(lan(s)), el => el.child(lan(s))))));
  }

  // ---- Popup --------------------------------------------------------------------------------

  // XH: primary is true for the accent wash, or a color for the same wash in that color (red Stop Both).
  button(t, id, label, onClick, primary) {
    const c = typeof primary === "string" ? primary : t.accent;
    return div().id(id).h(22).px(8).flex().flex_none().items_center().rounded(4).text_size(11.5).cursor_pointer()
      .when(primary, el => el.bg(c + "26").border(1).border_color(c + "59").text_color(c).hover(s => s.bg(c + "40")))
      .when(!primary, el => el.border(1).border_color(t.border).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => onClick(cx))
      .child(label);
  }

  // The Checkouts chip on a card: how many local checkouts the app's file lists. Opens the dialog.
  checkoutsChip(t, s) {
    if (s.orphan) return null;
    const list = s.record ?? [];
    const bad = Boolean(s.recordProblem) || list.some(c => c.problem);
    const color = bad ? t.blocked : t.accent;
    const tip = s.recordProblem ? `Can't read xh-checkouts.local.json: ${s.recordProblem}`
      : list.length ? `${list.map(c => `${c.id}: ${at(c, this.home)}${c.problem ? ` (${c.problem})` : ""}`).join("\n")}\nClick to edit.`
      : "Every package comes from its installed release. Click to add a checkout.";
    return div().id(`${s.root}-checkouts`).h(18).px(5).flex().flex_none().items_center().rounded(3).text_size(10.5)
      .cursor_pointer().tooltip(tip)
      .when(list.length > 0 || bad, c => c.bg(color + "26").border(1).border_color(color + "59").text_color(color).hover(st => st.bg(color + "40")))
      .when(!list.length && !bad, c => c.border(1).border_color(t.border).text_color(t.dim).hover(st => st.text_color(t.foreground)))
      .on_click(() => {
        closeOverlay(props().overlay);
        openOverlay({ mod: "xh-servers", kind: "dialog", width: 520, height: 420, props: { checkouts: s.root, machine: this.machine() } });
      })
      .child(list.length ? plural(list.length, "checkout") : "Checkouts");
  }

  // Rsbuild started with --lan: its likeliest URL for a phone. A click copies it, and the tooltip
  // lists the rest.
  lanTag(t, s) {
    const urls = lanUrls(s);
    if (!urls) return null;
    const el = div().id(`${s.root}-lan`).flex_none().px(5).rounded(3).bg(t.accent + "26").text_size(10.5).text_color(t.accent);
    if (!urls.length) return el.child("LAN: no network").tooltip("Started with --lan, but this machine has no network address.");
    return el.cursor_pointer().hover(st => st.bg(t.accent + "40"))
      .tooltip([`Click to copy ${urls[0]}`, ...(urls.length > 1 ? ["Also at:", ...urls.slice(1)] : [])].join("\n"))
      .on_click((_e, cx) => {
        cx.write_to_clipboard(urls[0]);
        this.copied = urls[0];
        cx.notify();
        cx.timer.after(2000, (cx) => { this.copied = null; cx.notify(); });
      })
      .child(this.copied === urls[0] ? `Copied ${urls[0]}` : `LAN ${urls[0]}`);
  }

  procRow(t, s, p) {
    const e = s[p], busy = this.busy[`${s.root}|${p}`] ?? this.busy[`${s.root}|both`];
    const id = `${s.root}-${p}`;
    // The file changed since this process started: make Restart the primary button until then.
    const changes = needsRestart(s, p);
    const restart = this.button(t, `${id}-restart`, "Restart", cx => this.act(cx, s, "restart", p), changes)
      .when(changes, el => el.tooltip("Restart to apply the checkout changes"));
    // Stopping from elsewhere (an agent, another window): wait it out, like our own busy state.
    const controls = busy || e.state === "stopping"
      ? [div().text_size(11.5).text_color(t.dim).child(BUSY_TEXT[busy ?? "stop"])]
      : e.state === "stopped"
        ? (s.orphan ? [] : [this.button(t, `${id}-start`, "Start", cx => this.act(cx, s, "start", p))])
        : [this.button(t, `${id}-stop`, "Stop", cx => this.act(cx, s, "stop", p)), ...(e.external || s.orphan ? [] : [restart])];
    const port = e.port && div().id(`${id}-port`).text_color(t.dim).cursor_pointer().hover(st => st.text_color(t.accent))
      .tooltip(p === "rsbuild" ? "Open the app" : "Ping the server")
      .on_click(() => {
        const host = (this.machine() && this.config?.hosts?.[this.machine()]) || "localhost";
        openUrl(p === "rsbuild" ? `http://${host}:${e.port}/app/` : `http://${host}:${e.port}/xh/ping`);
      })
      .child(`:${e.port}`);
    const state = crashed(e) ? `Exited ${e.exitCode}` : STATE_TEXT[e.state];
    const tag = (tagId, text, color) => div().id(tagId).flex_none().px(5).rounded(3).bg(t.raised).text_size(10.5).text_color(color).child(text);
    const local = e.checkouts ?? [];
    const row = h_flex().h(26).gap(8).items_center()
      .child(div().id(`${id}-dot`).flex_none().child(dot(t, e, 8, isInline(s, p)))
        .when(local.length > 0, el => el.tooltip(`Started with ${local.map(c => `${c.id} from ${at(c, this.home)}`).join(", ")}`)))
      .child(div().w(60).flex_none().whitespace_nowrap().text_color(t.foreground).child(TITLE[p]))
      .child(div().text_color(crashed(e) ? t.blocked : t.muted).child(state))
      .when(Boolean(port), el => el.child(port))
      .child(div().flex_1())
      .children(controls);
    if (!hasTags(s, p)) return row;
    const lan = p === "rsbuild" ? this.lanTag(t, s) : null;
    // Indented to line up with the process name: the 8px dot plus the 8px gap.
    const tags = h_flex().h(18).pl(16).gap(6).items_center().overflow_hidden()
      .when(Boolean(e.external), el => el.child(tag(`${id}-external`, "External", t.dim)))
      .when(Boolean(lan), el => el.child(lan))
      // XH: a throwaway server for agents (xh-server --agent-login): flag it, so nobody takes it for the real stack.
      .when(Boolean(e.agentLogin), el => el.child(tag(`${id}-agent-login`, "Agent login", t.accent)
        .tooltip(`Throwaway server: ${e.agentLogin.note ?? "app's agent settings"}. Log in as ${e.agentLogin.user} / ${e.agentLogin.password}. Restart keeps it.`)));
    return v_flex().gap(4).child(row).child(tags);
  }

  card(t, s) {
    const anyUp = PROCS.some(p => s[p].state !== "stopped");
    const external = PROCS.some(p => s[p].external);
    const both = anyUp
      ? [this.button(t, `${s.root}-stop-both`, "Stop Both", cx => this.act(cx, s, "stop", "both"), t.ansi1),
         ...(external || s.orphan ? [] : [this.button(t, `${s.root}-restart-both`, "Restart Both", cx => this.act(cx, s, "restart", "both"), true)])]
      : s.orphan ? [] : [this.button(t, `${s.root}-start-both`, "Start Both", cx => this.act(cx, s, "start", "both"), true)];
    const where = s.orphan ? `${s.name} (folder gone)` : s.name !== s.app ? s.name : null;
    const chip = this.checkoutsChip(t, s);
    return v_flex().gap(4).p(10).rounded(4).bg(t.surface).border(1).border_color(t.border)
      .child(h_flex().gap(8).items_center().pb(4)
        .child(div().flex_none().font_semibold().text_color(t.foreground).child(title(s.app)))
        .when(Boolean(where), el => el.child(div().min_w(0).text_color(s.orphan ? t.blocked : t.dim).truncate().child(where)))
        .child(div().flex_1())
        .when(Boolean(chip), el => el.child(chip))
        .children(both))
      .child(this.procRow(t, s, "rsbuild"))
      .child(this.procRow(t, s, "grails"));
  }

  renderPopup(t, data) {
    const list = stacksToShow(data);
    return v_flex().id("xh-servers-popup").size_full().p(10).gap(10).bg(t.popover).text_size(12.5).text_color(t.muted)
      .child(h_flex().gap(7).items_center()
        .child(image("mods/xh-servers/xh-mark.svg").w(31).h(12))
        .child(div().text_size(12).font_semibold().text_color(t.foreground).child("Hoist Servers")))
      .when(Boolean(data?.error), el => el.child(div().text_color(t.blocked)
        .child(`xh-server unavailable: ${data.error}. Install @xh/hoist-cli${data.machine ? ` on ${data.machine}` : ""}, with xh-server and xh-checkouts on its login shell's PATH or in ~/.local/bin.`)))
      .when(!list.length && !data?.error, el => el.child(div().text_color(t.dim)
        .child("No Hoist servers running. Open a space in a Hoist app to start one.")))
      .children(list.map(s => this.card(t, s)));
  }

  // ---- Checkouts dialog ---------------------------------------------------------------------

  // One stack's xh-checkouts.local.json: each checkout with Remove, Add for a missing Hoist library
  // (at xh-checkouts' default path), and Restart for any running process that started with others.
  renderCheckouts(t, s) {
    this.home = this.data?.home ?? null;
    const close = () => closeOverlay(props().overlay);
    const head = h_flex().gap(7).items_center()
      .child(image("mods/xh-servers/xh-mark.svg").w(31).h(12))
      .child(div().text_size(12).font_semibold().text_color(t.foreground).child(s ? `${title(s.app)} checkouts` : "Checkouts"))
      .child(div().min_w(0).truncate().text_color(t.dim).child(`${tilde(this.dialog, this.home)}${this.machine() ? ` on ${this.machine()}` : ""}`));
    const shell = v_flex().id("xh-checkouts").size_full().p(14).gap(10).bg(t.popover).text_size(12.5).text_color(t.muted).child(head);
    if (!s) {
      return shell.child(div().text_color(this.data?.error ? t.blocked : t.dim)
        .child(this.data?.error ? `xh-server unavailable: ${this.data.error}` : "Loading…"));
    }
    const list = s.record ?? [];
    // A checkout in the file that a running process didn't start with: it applies at the next restart.
    const pending = (c) => {
      const e = s[procOf(c.id)];
      return e.state !== "stopped" && !e.external && !(e.checkouts ?? []).some(r => r.id === c.id && norm(r.path) === norm(c.path));
    };
    const rows = list.map(c => {
      const busy = this.busy[`${s.root}|co|${c.id}`];
      return h_flex().id(`co-${c.id}`).gap(10).items_center().px(10).py(7).rounded(4).bg(t.surface).border(1).border_color(c.problem ? t.blocked + "59" : t.border)
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(6).items_center()
            .child(div().text_color(t.foreground).child(c.id))
            .when(pending(c), el => el.child(div().px(5).rounded(3).bg(t.raised).text_size(10.5).text_color(t.accent).child("at restart"))))
          .child(div().truncate().text_size(11.5).text_color(c.problem ? t.blocked : t.dim).child(c.problem ? `${tilde(c.path, this.home)}: ${c.problem}` : at(c, this.home))))
        .child(busy ? div().text_size(11.5).text_color(t.dim).child("Removing…")
          : this.button(t, `co-rm-${c.id}`, "Remove", cx => this.editCheckout(cx, s, "remove", c.id)));
    });
    const adds = HOIST_LIBS.filter(l => !inRecord(s, l.id)).map(l => {
      const d = s.defaults?.[l.id];
      if (this.busy[`${s.root}|co|${l.id}`]) return div().text_size(11.5).text_color(t.dim).child("Adding…");
      if (!d || d.problem) {
        return div().id(`co-add-${l.name}`).h(22).px(8).flex().items_center().rounded(4).text_size(11.5).border(1).border_color(t.border)
          .text_color(t.dim).opacity(0.5).tooltip(`Can't add ${l.name}: ${d?.problem ?? "no default checkout"}`).child(`Add ${l.name}`);
      }
      return this.button(t, `co-add-${l.name}`, `Add ${l.name}`, cx => this.editCheckout(cx, s, "set", l.name))
        .tooltip(`From ${tilde(d.path, this.home)}`);
    });
    const stale = PROCS.filter(p => needsRestart(s, p));
    const restartBusy = stale.some(p => this.busy[`${s.root}|${p}`]) || this.busy[`${s.root}|both`];
    return shell
      .child(div().text_size(11.5).text_color(t.dim)
        .child("The app builds these packages from local checkouts. Everyone working in this checkout shares the list, and so do its builds and tests. Agents add other packages with xh-checkouts."))
      .when(Boolean(s.recordProblem), el => el.child(div().text_color(t.blocked).child(`Can't read xh-checkouts.local.json: ${s.recordProblem}`)))
      .child(v_flex().id("co-list").flex_1().min_h(0).gap(6).overflow_y_scrollbar()
        .when(!list.length, el => el.child(div().text_color(t.dim).child("None. Every package comes from its installed release.")))
        .children(rows))
      .when(stale.length > 0, el => el.child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_color(t.accent).child(`${stale.map(p => TITLE[p]).join(" and ")} still run${stale.length === 1 ? "s" : ""} with the old checkouts.`))
        .child(restartBusy ? div().text_size(11.5).text_color(t.dim).child("Restarting…")
          : this.button(t, "co-restart", stale.length === 2 ? "Restart Both" : `Restart ${TITLE[stale[0]]}`,
            cx => this.act(cx, s, "restart", stale.length === 2 ? "both" : stale[0]), true))))
      .child(h_flex().gap(8).items_center()
        .children(adds)
        .child(div().flex_1())
        .child(this.button(t, "co-close", "Close", close)));
  }
}
