#!/usr/bin/env node
// Prints the upgrade notes of every breaking release after --from up to this installed core, oldest first
// (upgrades/<version>.md, shipped in the package). The skill content-engineer-upgrade reads them to update a
// project's own plugins.
//   npx content-engineer-upgrade --from 0.3.1        notes for 0.3.1 → installed
//   npx content-engineer-upgrade --from 0.3.1 --list versions only
// Exit 0 with "NO BREAKING CHANGES" when there are none; exit 3 with "MISMATCH" when the installed core's code does
// not match its own notes (a broken release: nothing to apply).
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECTIONS = ["Who is affected", "What changed", "Steps", "Check"];

/** "0.3.10" → [0, 3, 10]; a pre-release (0.4.0-rc.1) sorts before its release. */
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v).trim());
  if (!m) throw new Error(`not a version: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? null];
}

export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  if (x[3] === y[3]) return 0;
  if (x[3] === null) return 1;
  if (y[3] === null) return -1;
  return x[3] < y[3] ? -1 : 1;
}

/** One note: front matter (version, summary, plugin_api, python_core) and its four sections. */
export function parseNote(text, file = "note") {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`${file}: no front matter`);
  const meta = Object.fromEntries(m[1].split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => {
    const i = l.indexOf(":");
    if (i < 0) throw new Error(`${file}: bad front matter line: ${l}`);
    return [l.slice(0, i).trim(), l.slice(i + 1).replace(/\s+#.*$/, "").trim().replace(/^"(.*)"$/, "$1")];
  }));
  if (!meta.version) throw new Error(`${file}: front matter needs version`);
  if (!meta.summary) throw new Error(`${file}: front matter needs summary`);
  parseVersion(meta.version);
  const body = m[2];
  const missing = SECTIONS.filter((s) => !new RegExp(`^## ${s}\\s*$`, "m").test(body));
  if (missing.length) throw new Error(`${file}: missing sections: ${missing.join(", ")}`);
  return { ...meta, plugin_api: meta.plugin_api ? Number(meta.plugin_api) : undefined, body: body.trim() };
}

export function readNotes(dir = join(PKG, "upgrades")) {
  return readdirSync(dir).filter((f) => /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?\.md$/.test(f))
    .map((f) => {
      const n = parseNote(readFileSync(join(dir, f), "utf8"), f);
      if (`${n.version}.md` !== f) throw new Error(`${f}: front matter says version ${n.version}`);
      return n;
    })
    .sort((a, b) => compareVersions(a.version, b.version));
}

/**
 * The installed core's PLUGIN_API from its build (code and types), or null when it cannot be read. Code and types
 * that disagree are a broken build: returned as NaN, which matches no note.
 */
export function installedPluginApi(pkg = PKG) {
  const read = (f) => {
    try {
      const m = /PLUGIN_API(?:: \d+)? = (\d+)/.exec(readFileSync(join(pkg, "dist", f), "utf8"));
      return m ? Number(m[1]) : null;
    } catch {
      return null;
    }
  };
  const js = read("plugins.js"), dts = read("plugins.d.ts");
  if (js === null) return null;
  return dts === null || dts === js ? js : NaN;
}

/** A package whose code does not match its own notes (the newest plugin_api ≠ its PLUGIN_API): a broken release. */
export function apiMismatch(allNotes, to, installedApi) {
  if (installedApi === null) return null;
  const last = allNotes.filter((n) => n.plugin_api && compareVersions(n.version, to) <= 0).pop();
  if (Number.isNaN(installedApi)) return "its code and its types disagree on PLUGIN_API";
  return last && last.plugin_api !== installedApi
    ? `note ${last.version} says PLUGIN_API ${last.plugin_api}, the installed core has ${installedApi}`
    : null;
}

/** Notes for versions after `from` up to and including `to`. */
export function notesBetween(notes, from, to) {
  return notes.filter((n) => compareVersions(n.version, from) > 0 && compareVersions(n.version, to) <= 0);
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const installed = JSON.parse(readFileSync(join(PKG, "package.json"), "utf8")).version;
  const from = arg("--from"), to = arg("--to") ?? installed;
  if (!from) {
    console.error("usage: content-engineer-upgrade --from <version you had> [--to <version>] [--list]");
    return 1;
  }
  const all = readNotes();
  const notes = notesBetween(all, from, to);
  const api = installedPluginApi();
  console.log(`@focusreactive/content-engineer-dashboard-core ${from} → ${to}${api === null ? "" : `, PLUGIN_API ${api}`}`);
  const bad = to === installed ? apiMismatch(all, to, api) : null;
  if (bad) {
    console.log(`MISMATCH: ${bad}. This core release does not match its own upgrade notes: change nothing, report it.`);
    return 3;
  }
  if (!notes.length) { console.log("NO BREAKING CHANGES"); return 0; }
  for (const n of notes) {
    if (argv.includes("--list")) { console.log(`${n.version}  ${n.summary}`); continue; }
    console.log(`\n=== ${n.version}: ${n.summary}`);
    if (n.plugin_api) console.log(`PLUGIN_API becomes ${n.plugin_api}`);
    if (n.python_core) console.log(`Python core: ${n.python_core}`);
    console.log(`\n${n.body}`);
  }
  return 0;
}

const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isMain()) process.exitCode = main(process.argv.slice(2));
