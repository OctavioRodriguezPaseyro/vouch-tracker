// Synthetic drift test. Never writes data/ and never touches the real baseline.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { diff } from "../src/tracker.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const baseline = JSON.parse(readFileSync(join(ROOT, "data", "baseline.json"), "utf8"));
if (baseline?.kind !== "baseline" || !baseline?.data) {
  throw new Error("data/baseline.json is not a valid baseline");
}

const current = structuredClone(baseline.data);
current.github.head_sha = "0".repeat(40);
current.github.package_version = "0.0.0-test";
current.npm.latest = "0.0.0-test";
current.npm.cli_sha256 = "0".repeat(64);
current.npm.readme_sha256 = "0".repeat(64);
current.npm.integrity = "sha512-test";
current.npm.integrity_verified = false;
current.tag = null;
current.drift = {
  ...current.drift,
  main_ahead_of_tag: 0,
  same_version_different_commits: false,
};

const alerts = diff(baseline.data, current);
const fields = new Set(alerts.map((a) => a.field));
const expected = [
  "github.head_sha",
  "github.package_version",
  "npm.latest",
  "npm.cli_sha256",
  "npm.readme_sha256",
  "npm.integrity",
  "npm.integrity_verified",
  "tag.name",
  "tag.commit",
  "tag.compared_to_main.ahead_by",
  "drift.same_version_different_commits",
];

const missing = expected.filter((field) => !fields.has(field));
if (missing.length > 0) {
  console.error(JSON.stringify({ ok: false, missing, alerts }, null, 2));
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      baseline_created_at: baseline.created_at,
      alert_count: alerts.length,
      fields: [...fields].sort(),
      note: "synthetic only; data/ was not modified",
    },
    null,
    2,
  ),
);
