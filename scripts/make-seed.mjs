import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const source =
  process.argv[2] ?? join(homedir(), ".local", "share", "vouch-track", "baseline.json");
const baseline = JSON.parse(readFileSync(source, "utf8"));

if (baseline?.kind !== "baseline" || !baseline?.data || !baseline?.created_at) {
  throw new Error(`not a vouch-track baseline: ${source}`);
}

const value = JSON.stringify(baseline);
const sql =
  "INSERT INTO state (key, value, updated_at) VALUES ('baseline', '" +
  value.replaceAll("'", "''") +
  "', '" +
  baseline.created_at.replaceAll("'", "''") +
  "') ON CONFLICT(key) DO NOTHING;\n";

writeFileSync("seed-baseline.sql", sql);

console.log(
  JSON.stringify(
    {
      source,
      baseline_created_at: baseline.created_at,
      baseline_sha256: createHash("sha256").update(readFileSync(source)).digest("hex"),
      sql_bytes: Buffer.byteLength(sql),
    },
    null,
    2,
  ),
);
