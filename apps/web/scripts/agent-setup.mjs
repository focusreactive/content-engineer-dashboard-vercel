#!/usr/bin/env node
// Helper for the AI agent that sets this project up (docs/AGENT-SETUP.md). Keys stay in files in the setup folder
// and go straight into Vercel, GitHub or an HTTP header: this script never prints one. Works on macOS, Linux and
// Windows (PowerShell too: no argument needs quotes). Every command returns within about two minutes.
//
//   ask <name>                       empty file <name>.txt for the person to paste a key into; opens it in an editor
//   check <name>                     is the file filled? (prints its length, never the value)
//   random <name>                    a new random key in <name>.txt (keeps an existing one)
//   open <name or path>              open a file in a text editor (the admin key, a manifest)
//   env <VAR> <name> --scope <team> [--plain]
//                                    Vercel production variable <VAR> = the file's content (sensitive unless --plain)
//   gh-secret <VAR> <name>           the repository's Dependabot secret <VAR> = the file's content
//   github-gate [name]               does the GitHub token in <name>.txt (default github-token) reach the packages?
//   git-author                       commits in this repository come from the signed-in GitHub account (git config)
//   google-email                     the service account's email from google-key.json
//   run <app> week                   start the latest week's run; prints the run id
//   run <app> history [weeks]        collect the past weeks (default 52, up to 69), newest first, in short runs
//   run <app> backfill <Sunday,Sunday,...>
//                                    start a run for given past weeks (YYYY-MM-DD, up to 26)
//   wait <app> <run id>              wait up to ~100 s, following history runs; exit 0 done, 3 still running
//                                    (call again with the id it prints), 1 anything else
//   status <app> <run id>            a run's status, once
//   mcp-claude <app>                 add the project's MCP server to Claude Code (ask the person first)
//   cleanup                          delete the setup folder
//
// Run as: node scripts/agent-setup.mjs <command> ... The setup folder: ~/.content-engineer-setup (or CE_SETUP_DIR).
// A <name> without a slash means <folder>/<name>.txt; "google-key" means <folder>/google-key.json.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";

const DIR = process.env.CE_SETUP_DIR || join(homedir(), ".content-engineer-setup");
const WIN = platform() === "win32";
const [cmd, ...args] = process.argv.slice(2);

function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}
function folder() {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  if (!WIN) chmodSync(DIR, 0o700);
  return DIR;
}
function fileOf(name) {
  if (!name) fail("Which file? Give a name, e.g. github-token.");
  if (/[\\/]/.test(name)) return name;
  return join(folder(), name === "google-key" ? "google-key.json" : `${name}.txt`);
}
function read(name) {
  const f = fileOf(name);
  if (!existsSync(f)) fail(`${f} does not exist yet.`);
  const v = readFileSync(f, "utf8").replace(/^﻿/, "").trim();
  if (!v) fail(`${f} is empty: the person has not pasted the value yet, or did not save the file.`);
  return v;
}
function write(f, text) {
  writeFileSync(f, text, { mode: 0o600 });
  if (!WIN) chmodSync(f, 0o600);
}
function flag(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function openFile(f) {
  console.log(`File: ${f}`);
  const [bin, argv] = platform() === "darwin" ? ["open", ["-e", f]] : WIN ? ["notepad.exe", [f]] : ["xdg-open", [f]];
  const p = spawn(bin, argv, { detached: true, stdio: "ignore" });
  p.on("error", () => console.log("Could not open an editor: ask the person to open the file above themselves."));
  p.unref();
}
// Programs: gh and git are .exe on Windows, so they run without a shell (arguments are passed exactly). npx and an
// npm-installed claude are .cmd files, which need a shell; their arguments here have no spaces, or are quoted.
function exec(bin, argv, opts = {}) {
  const shell = WIN && (bin === "npx" || opts.cmdFile);
  const a = shell ? argv.map((x) => (/[\s"&|<>^]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x)) : argv;
  const r = spawnSync(bin, a, {
    input: opts.input, encoding: "utf8", shell,
    stdio: [opts.input === undefined ? "ignore" : "pipe", opts.capture ? "pipe" : "inherit", "inherit"],
  });
  if (r.error) fail(`${bin}: ${r.error.code === "ENOENT" ? "not installed or not found" : r.error.message}`);
  return r;
}
function base(app) {
  if (!app) fail("Give the app's address, e.g. https://my-project.vercel.app");
  return app.replace(/\/+$/, "").replace(/^(?!https?:\/\/)/, "https://");
}
async function api(app, path, init = {}) {
  let res;
  try {
    res = await fetch(base(app) + path, {
      ...init,
      headers: { authorization: `Bearer ${read("admin-key")}`, "content-type": "application/json" },
    });
  } catch (e) {
    fail(`Could not reach ${base(app)}: ${e.cause?.code ?? e.message}`);
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 500); }
  if (!res.ok) fail(`${res.status} ${res.statusText}: ${typeof body === "string" ? body : JSON.stringify(body)}`);
  return body;
}
function summary(r) {
  const out = { id: r.id, kind: r.job?.kind, status: r.status };
  if (r.error) out.error = r.error;
  if (r.calls && (r.calls.unanswerable?.length || r.calls.failed?.length)) out.openCalls = r.calls;
  if (r.dashboard) out.dashboard = r.dashboard;
  if (r.history) out.history = { fetched: r.history.fetched?.length ?? 0, left: r.history.left };
  if (r.status !== "done" && typeof r.log === "string" && r.log.trim()) out.lastLog = r.log.trim().split("\n").slice(-20);
  return out;
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SUNDAY = /^\d{4}-\d{2}-\d{2}$/;

switch (cmd) {
  case "ask": {
    const f = fileOf(args[0]);
    if (!existsSync(f)) write(f, "");
    openFile(f);
    console.log(`Ask the person to paste the value into it, save (Cmd+S / Ctrl+S), close it and say "done".`);
    break;
  }
  case "check": {
    const v = read(args[0]);
    console.log(`${fileOf(args[0])}: filled, ${v.length} characters${/\s/.test(v) ? " (it contains spaces or line breaks: check that it was copied whole and nothing else)" : ""}.`);
    break;
  }
  case "random": {
    const f = fileOf(args[0]);
    if (existsSync(f) && readFileSync(f, "utf8").trim()) console.log(`${f} already has a key; keeping it.`);
    else { write(f, randomBytes(24).toString("hex")); console.log(`New key in ${f}.`); }
    break;
  }
  case "open": {
    openFile(fileOf(args[0]));
    break;
  }
  case "env": {
    const [name, src] = args;
    const team = flag("--scope");
    if (!name || !src || !team) fail("Usage: env <VAR> <file name> --scope <team>");
    const argv = ["-y", "vercel", "env", "add", name, "--environment", "production", "--force", "--yes", "--scope", team,
      args.includes("--plain") ? "--no-sensitive" : "--sensitive"];
    process.exit(exec("npx", argv, { input: read(src) }).status ?? 1);
  }
  case "gh-secret": {
    const [name, src] = args;
    if (!name || !src) fail("Usage: gh-secret <VAR> <file name>");
    process.exit(exec("gh", ["secret", "set", name, "--app", "dependabot"], { input: read(src) }).status ?? 1);
  }
  case "github-gate": {
    const res = await fetch("https://api.github.com/orgs/focusreactive/packages/npm/content-engineer-dashboard-core", {
      headers: { authorization: `Bearer ${read(args[0] || "github-token")}`, accept: "application/vnd.github+json" },
    });
    const scopes = res.headers.get("x-oauth-scopes") ?? "";
    if (res.ok) console.log(`OK: the token reaches FocusReactive's packages (scopes: ${scopes || "none listed"}).`);
    else if (res.status === 401) fail("401: the token is wrong or expired (copied whole?).");
    else if (res.headers.get("x-github-sso")) fail("403, single sign-on: on github.com/settings/tokens, next to the token, Configure SSO -> Authorize for focusreactive.");
    else if (!/\bread:packages\b|\bwrite:packages\b/.test(scopes)) fail(`${res.status}: the token lacks read:packages (it has: ${scopes || "none"}). Make a new one with read:packages ticked.`);
    else fail(`${res.status}: the token works but GitHub did not find the package (check read:packages and try again; if it persists, ask FocusReactive).`);
    break;
  }
  case "git-author": {
    const r = exec("gh", ["api", "user"], { capture: true });
    if (r.status !== 0) fail("gh api user failed: is GitHub CLI signed in (gh auth status)?");
    const u = JSON.parse(r.stdout);
    const email = `${u.id}+${u.login}@users.noreply.github.com`;
    for (const [k, v] of [["user.name", u.name || u.login], ["user.email", email]]) {
      if (exec("git", ["config", k, v]).status !== 0) fail("git config failed: run this inside the project's folder.");
    }
    console.log(`Commits in this repository: ${u.name || u.login} <${email}> (GitHub account ${u.login}).`);
    break;
  }
  case "google-email": {
    let k;
    try { k = JSON.parse(read("google-key")); } catch { fail("google-key.json is not a Google key file (not JSON)."); }
    if (k.type !== "service_account" || !k.client_email || !k.private_key) fail("google-key.json is not a service account key.");
    console.log(k.client_email);
    break;
  }
  case "run": {
    const [app, kind = "week", weeks] = args;
    let job;
    if (kind === "week") job = { kind: "week" };
    else if (kind === "history") {
      const n = weeks === undefined ? 52 : Number(weeks);
      if (!Number.isInteger(n) || n < 1 || n > 69) fail("Usage: run <app> history [weeks] (1 to 69; default 52)");
      job = { kind: "history", weeks: n };
    } else if (kind === "backfill") {
      const list = (weeks ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      if (!list.length || !list.every((w) => SUNDAY.test(w))) fail("Usage: run <app> backfill 2026-11-29,2026-11-22 (Sundays, comma-separated)");
      if (list.length > 26) fail("At most 26 weeks per run: split them.");
      job = { kind: "backfill", weeks: list };
    } else fail(`Unknown run "${kind}": week, history or backfill.`);
    const started = await api(app, "/api/runs", { method: "POST", body: JSON.stringify(job) });
    if (!started?.id) fail(`The app did not start a run: ${JSON.stringify(started)}`);
    console.log(`Started run ${started.id} (${started.status}). Now: node scripts/agent-setup.mjs wait ${base(app)} ${started.id}`);
    break;
  }
  case "wait": {
    const [app, first] = args;
    if (!first) fail("Usage: wait <app> <run id>");
    let id = first;
    for (let i = 0; ; i++) {
      const r = await api(app, `/api/runs/${encodeURIComponent(id)}`);
      if (r.next) {
        // a history run is done and the next one started: follow it
        const h = r.history ? ` (${r.history.left} weeks left)` : "";
        console.log(`Run ${id} done${h}; next run ${r.next}.`);
        id = r.next;
      } else if (!["queued", "running"].includes(r.status)) {
        console.log(JSON.stringify(summary(r), null, 2));
        process.exit(r.status === "done" ? 0 : 1);
      }
      if (i >= 4) fail(`Still running. Call: node scripts/agent-setup.mjs wait ${base(app)} ${id}  (a week takes 2-3 minutes, history a few minutes per month).`, 3);
      await sleep(20_000);
    }
  }
  case "status": {
    if (!args[1]) fail("Usage: status <app> <run id>");
    console.log(JSON.stringify(summary(await api(args[0], `/api/runs/${encodeURIComponent(args[1])}`)), null, 2));
    break;
  }
  case "mcp-claude": {
    const url = base(args[0]) + "/api/mcp";
    const argv = ["mcp", "add", "--scope", "user", "--transport", "http", "content-engineer", url,
      "--header", `Authorization: Bearer ${read("admin-key")}`];
    let r = spawnSync("claude", argv, { stdio: ["ignore", "ignore", "inherit"] });
    if (r.error?.code === "ENOENT" && WIN) r = exec("claude", argv, { cmdFile: true }); // npm-installed claude.cmd
    if (r.error || r.status !== 0) fail("The `claude` command is not available (the desktop app does not install it). Help the person add it by hand instead (docs/REFERENCE.md: 'Your data in Claude, Cursor and other AI assistants').");
    console.log(`Added "content-engineer" (${url}) to Claude Code. New sessions see it.`);
    break;
  }
  case "cleanup": {
    rmSync(DIR, { recursive: true, force: true });
    console.log(`Deleted ${DIR}.`);
    break;
  }
  default:
    console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
}
