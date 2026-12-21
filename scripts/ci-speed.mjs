#!/usr/bin/env node
// Reports how long the merge gate (the `checks` and `play` jobs) takes on GitHub.
// Usage: node scripts/ci-speed.mjs [days=7] [branch=main]
// Needs the `gh` CLI signed in. The two jobs run side by side, so the gate time is the slower one.
import { execFileSync } from "node:child_process";

const days = Number(process.argv[2] ?? 7);
const branch = process.argv[3] ?? "main";
const repo = "pmatev/duck-game";
const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
const secs = (a, b) => (new Date(b) - new Date(a)) / 1000;
const median = (xs) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const runs = [];
for (let page = 1; page <= 5; page++) {
  const q = `repos/${repo}/actions/runs?branch=${encodeURIComponent(branch)}&status=success&created=>=${since}&per_page=100&page=${page}`;
  const batch = api(q).workflow_runs;
  runs.push(...batch);
  if (batch.length < 100) break;
}

const byCommit = new Map(); // head_sha -> { checks, play, steps }
for (const run of runs) {
  if (run.name !== "Checks" && run.name !== "Play test") continue;
  for (const job of api(`repos/${repo}/actions/runs/${run.id}/jobs`).jobs) {
    // The play tests run as shards ("play (1/4)" ...) and then the required "play" job, which only
    // waits for them: the play time is from the first shard's start to the end of "play".
    const name = job.name.startsWith("play") ? "play" : job.name;
    if (name !== "checks" && name !== "play") continue;
    if (job.conclusion !== "success") continue;
    const entry = byCommit.get(run.head_sha) ?? { steps: {}, span: {} };
    const span = (entry.span[name] ??= { start: job.started_at, end: job.completed_at });
    if (job.started_at < span.start) span.start = job.started_at;
    if (job.completed_at > span.end) span.end = job.completed_at;
    entry[name] = secs(span.start, span.end);
    for (const step of job.steps ?? []) {
      if (!step.started_at || !step.completed_at) continue;
      const key = `${name}: ${step.name}`;
      entry.steps[key] = Math.max(entry.steps[key] ?? 0, secs(step.started_at, step.completed_at)); // slowest shard
    }
    byCommit.set(run.head_sha, entry);
  }
}

const full = [...byCommit.values()].filter((e) => e.checks != null && e.play != null);
const gate = full.map((e) => Math.max(e.checks, e.play));
const fmt = (s) => (Number.isNaN(s) ? "n/a" : `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, "0")}s`);

console.log(`Gate on ${branch}, last ${days} days: ${full.length} commits`);
console.log(`  gate (slower job): median ${fmt(median(gate))}, worst ${fmt(Math.max(...gate))}`);
// Runs come newest first, so this is the last 5 commits: the window median lags when tests grow fast
console.log(`  last 5 commits:    median ${fmt(median(gate.slice(0, 5)))}`);
console.log(`  checks job:        median ${fmt(median(full.map((e) => e.checks)))}`);
console.log(`  play job:          median ${fmt(median(full.map((e) => e.play)))}`);
console.log(`  Actions minutes:   ${Math.round(full.reduce((t, e) => t + e.checks + e.play, 0) / 60)}`);

const stepNames = [...new Set(full.flatMap((e) => Object.keys(e.steps)))];
const stepMedians = stepNames
  .map((name) => [name, median(full.map((e) => e.steps[name]).filter((x) => x != null))])
  .filter(([, s]) => s >= 2)
  .sort((a, b) => b[1] - a[1]);
console.log("Slowest steps (median):");
for (const [name, s] of stepMedians) console.log(`  ${fmt(s)}  ${name}`);
