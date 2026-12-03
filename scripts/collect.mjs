// Weekly exact check, run by GitHub Actions. No Cloudflare CPU limit.
// Reads the immutable baseline from data/baseline.json and writes latest/history.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collect, diff } from "../src/tracker.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
mkdirSync(DATA, { recursive: true });

const baselinePath = join(DATA, "baseline.json");
const latestPath = join(DATA, "latest.json");
const historyPath = join(DATA, "history.jsonl");
const alertsPath = join(DATA, "alerts.json");

const started = performance.now();
const event = process.env.TRACKER_EVENT || null;
const schedule = process.env.TRACKER_SCHEDULE || null;
const validation =
  event === "workflow_dispatch" || (Boolean(schedule) && schedule !== "17 12 * * 1");
const report = await collect(
  { GITHUB_TOKEN: process.env.GITHUB_TOKEN },
  { knownVersion: null, forceExact: true },
);

let baseline = null;
let alerts = [];
if (existsSync(baselinePath)) {
  baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  if (baseline?.kind !== "baseline" || !baseline?.data) {
    throw new Error("data/baseline.json is not a valid baseline");
  }
  alerts = diff(baseline.data, report);
} else {
  baseline = { kind: "baseline", created_at: report.checked_at, data: report };
  writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + "\n");
}

const now = new Date().toISOString();
const snapshot = {
  kind: "snapshot",
  checked_at: report.checked_at,
  scheduled_at: now,
  trigger: "github-actions",
  event,
  schedule,
  validation,
  baseline_created_at: baseline.created_at,
  alerts,
  data: report,
};

writeFileSync(latestPath, JSON.stringify(snapshot, null, 2) + "\n");
appendFileSync(
  historyPath,
  JSON.stringify({
    scheduled_at: now,
    checked_at: report.checked_at,
    trigger: "github-actions",
    event,
    schedule,
    validation,
    status: "ok",
    alerts,
    error: null,
    duration_ms: Math.round(performance.now() - started),
  }) + "\n",
);

if (alerts.length > 0) {
  writeFileSync(alertsPath, JSON.stringify(alerts, null, 2) + "\n");
} else if (existsSync(alertsPath)) {
  rmSync(alertsPath);
}

console.log(
  JSON.stringify(
    {
      checked_at: report.checked_at,
      event,
      schedule,
      validation,
      artifact_source: report.npm.artifact_source,
      exact_verification: report.npm.exact_verification,
      cli_sha256: report.npm.cli_sha256,
      readme_sha256: report.npm.readme_sha256,
      integrity_verified: report.npm.integrity_verified,
      head_sha: report.github.head_sha,
      npm_latest: report.npm.latest,
      tag: report.tag?.name ?? null,
      main_ahead_of_tag: report.drift.main_ahead_of_tag,
      same_version_different_commits: report.drift.same_version_different_commits,
      alerts: alerts.length,
      duration_ms: Math.round(performance.now() - started),
    },
    null,
    2,
  ),
);
