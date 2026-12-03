import { readFileSync } from "node:fs";

const latest = JSON.parse(readFileSync("data/latest.json", "utf8"));
const checked = Date.parse(latest.checked_at);
if (!Number.isFinite(checked)) throw new Error("data/latest.json has an invalid checked_at");

const ageDays = (Date.now() - checked) / 86_400_000;
const stale = ageDays > 8;
console.log(
  JSON.stringify(
    {
      checked_at: latest.checked_at,
      age_days: Number(ageDays.toFixed(2)),
      threshold_days: 8,
      stale,
    },
    null,
    2,
  ),
);

if (stale) process.exit(2);
