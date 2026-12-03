// Synthetic stale test. Never reads or writes data/latest.json or history.

import { checkAge, STALE_THRESHOLD_DAYS } from "./stale-logic.mjs";

const now = Date.now();
const day = 86_400_000;

const fresh = checkAge(new Date(now - day).toISOString(), now);
const edge = checkAge(new Date(now - STALE_THRESHOLD_DAYS * day).toISOString(), now);
const missed = checkAge(new Date(now - 8 * day).toISOString(), now);

const ok = fresh.stale === false && edge.stale === false && missed.stale === true;
console.log(
  JSON.stringify(
    {
      ok,
      threshold_days: STALE_THRESHOLD_DAYS,
      fresh,
      edge,
      missed,
      note: "synthetic only; data/ was not modified",
    },
    null,
    2,
  ),
);

if (!ok) process.exit(1);
