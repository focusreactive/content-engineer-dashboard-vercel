#!/usr/bin/env node
// Sends a local workspace's data to a deployed project's store (only changed files), then asks the project to
// rebuild those weeks: for collection that stays on a computer (src/push.ts).
//   npx content-engineer-push <workspace> --app https://content.example.com [--env-file .env.local] [--dry-run]
// Needs BLOB_READ_WRITE_TOKEN (the project's Blob store; `vercel env pull` writes it to .env.local), CE_STORE_PREFIX
// if the project sets one, and CE_API_KEY for --app. Values are read from the env or --env-file and never printed.
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const dry = args.includes("--dry-run") ? (args.splice(args.indexOf("--dry-run"), 1), true) : false;
const app = flag("--app")?.replace(/\/$/, "");
const envFile = flag("--env-file");
const dir = args[0] && resolve(args[0]);
if (!dir) {
  console.error("usage: content-engineer-push <workspace> [--app <url>] [--env-file <file>] [--dry-run]");
  process.exit(1);
}
if (envFile) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/.exec(line);
    if (m && ["BLOB_READ_WRITE_TOKEN", "CE_STORE_PREFIX", "CE_API_KEY"].includes(m[1]) && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error("BLOB_READ_WRITE_TOKEN is not set (the project's Blob store: `vercel env pull .env.local`, then --env-file .env.local)");
  process.exit(1);
}
if (app && !process.env.CE_API_KEY) {
  console.error("CE_API_KEY is not set (needed to start the rebuild on --app)");
  process.exit(1);
}

const { pushFolder } = await import("../dist/push.js");
const { BlobStore } = await import("../dist/store/blob.js");
const store = new BlobStore({ prefix: process.env.CE_STORE_PREFIX || undefined });
const t0 = Date.now();
const r = await pushFolder(dir, store, { dryRun: dry });
const mb = (r.bytes / 1048576).toFixed(1);
console.log(`${dry ? "would send" : "sent"} ${r.uploaded.length} file(s), ${mb} MB (${r.same} unchanged) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (!r.uploaded.length || dry) process.exit(0);

// the weeks arrive built (pages.csv etc.), so the server rebuilds one: the newest changed week (or the newest week
// when only data outside the weeks changed, e.g. decay reports); that also refreshes the history, the read model
// and the dashboard. One run: a second one at the same time would find the workspace busy.
const week = r.weeks.at(-1) ?? readdirSync(join(dir, "snapshots")).filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w)).sort().at(-1);
if (!week) process.exit(0);
const job = { kind: "build", weeks: [week] };
if (!app) {
  console.log(`rebuild on the server: POST /api/runs ${JSON.stringify(job)}`);
  process.exit(0);
}
const res = await fetch(`${app}/api/runs`, {
  method: "POST",
  headers: { authorization: `Bearer ${process.env.CE_API_KEY}`, "content-type": "application/json" },
  body: JSON.stringify(job),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) { console.error(`rebuild not started (${res.status}): ${JSON.stringify(body)}`); process.exit(1); }
console.log(`rebuild started: ${body.id} (week ${week}); GET ${app}/api/runs/${body.id}`);
