import { readFileSync } from "node:fs";
import { checkAge } from "./stale-logic.mjs";

const latest = JSON.parse(readFileSync("data/latest.json", "utf8"));
const result = checkAge(latest.checked_at);
console.log(JSON.stringify(result, null, 2));

if (result.stale) process.exit(2);
