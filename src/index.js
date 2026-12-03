// Thin status page. The weekly exact check runs in GitHub Actions; this Worker
// only reads the committed snapshot and history from the tracker repository.

const REPO = "OctavioRodriguezPaseyro/vouch-tracker";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/data`;

const json = (value, init = {}) =>
  new Response(JSON.stringify(value, null, 2) + "\n", {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(init.headers ?? {}),
    },
  });

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

async function fetchText(url) {
  const res = await fetch(url, { cf: { cacheTtl: 60, cacheEverything: true } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url));
}

async function statusPayload() {
  const [latest, historyText] = await Promise.all([
    fetchJson(`${RAW}/latest.json`),
    fetchText(`${RAW}/history.jsonl`),
  ]);
  const recent = historyText
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .slice(-20)
    .reverse();
  return { latest, recent_runs: recent };
}

function renderStatus(payload) {
  const latest = payload.latest;
  const data = latest?.data;
  const alerts = latest?.alerts ?? [];
  const drift = data?.drift ?? {};
  const rows = payload.recent_runs ?? [];
  const lastRun = rows[0];
  const ageDays = latest?.checked_at
    ? (Date.now() - Date.parse(latest.checked_at)) / 86_400_000
    : null;
  const stale = ageDays === null || ageDays > 8;

  const alertRows = alerts.length
    ? alerts
        .map(
          (a) =>
            `<tr><td>${escapeHtml(a.field)}</td><td>${escapeHtml(JSON.stringify(a.baseline))}</td><td>${escapeHtml(JSON.stringify(a.current))}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="3">No alerts against the baseline.</td></tr>`;

  const driftRows = Object.entries(drift)
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(String(v))}</td></tr>`)
    .join("");

  const runRows = rows.length
    ? rows
        .map(
          (r) =>
            `<tr><td>${escapeHtml(r.scheduled_at)}</td><td>${escapeHtml(r.checked_at)}</td><td>${escapeHtml(r.trigger)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(r.alerts?.length ?? 0)}</td><td>${escapeHtml(r.duration_ms)} ms</td><td>${escapeHtml(r.error ?? "")}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="7">No runs yet.</td></tr>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vouch tracker</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: ui-sans-serif, system-ui, sans-serif; max-width: 1100px; margin: 2rem auto; padding: 0 1rem; line-height: 1.45; }
  h1 { margin-bottom: 0.2rem; }
  h2 { margin-top: 2rem; }
  table { border-collapse: collapse; width: 100%; margin: 0.5rem 0 1rem; font-size: 0.9rem; }
  th, td { border: 1px solid #8884; padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; }
  th { background: #8881; }
  code { word-break: break-all; }
  .muted { opacity: 0.7; }
  .bad { color: #c0392b; font-weight: 600; }
</style>
</head>
<body>
<h1>Vouch tracker</h1>
<p class="muted">Weekly exact check in <a href="https://github.com/${REPO}/actions">GitHub Actions</a>; this Worker only renders the committed snapshot. Cron: Monday 12:00 UTC (09:00 Uruguay).</p>
<p>Baseline: <code>${escapeHtml(latest?.baseline_created_at ?? "not created")}</code></p>
<p>Latest successful check: <code>${escapeHtml(latest?.checked_at ?? "none")}</code> · Alerts: <span class="${alerts.length ? "bad" : ""}">${escapeHtml(alerts.length)}</span></p>
<p>Snapshot age: <strong>${escapeHtml(ageDays === null ? "—" : ageDays.toFixed(1) + " days")}</strong>${stale ? ` · <span class="bad">STALE: no snapshot newer than 8 days</span>` : ""}</p>
<p>Last attempt: <code>${escapeHtml(lastRun?.checked_at ?? "none")}</code> · status <strong>${escapeHtml(lastRun?.status ?? "—")}</strong>${lastRun?.error ? ` · ${escapeHtml(lastRun.error)}` : ""}</p>

<h2>Current artifact</h2>
<table>
<tr><th>GitHub main</th><td><code>${escapeHtml(data?.github?.head_sha ?? "—")}</code> · package ${escapeHtml(data?.github?.package_version ?? "—")}</td></tr>
<tr><th>npm latest</th><td>${escapeHtml(data?.npm?.latest ?? "—")} · CLI <code>${escapeHtml(data?.npm?.cli_sha256 ?? "—")}</code></td></tr>
<tr><th>Tag</th><td>${escapeHtml(data?.tag?.name ?? "—")} · <code>${escapeHtml(data?.tag?.commit ?? "—")}</code> · main ahead ${escapeHtml(data?.tag?.compared_to_main?.ahead_by ?? "—")}</td></tr>
<tr><th>Artifact source</th><td>${escapeHtml(data?.npm?.artifact_source ?? "—")} · exact ${escapeHtml(data?.npm?.exact_verification ?? "—")}</td></tr>
<tr><th>Integrity</th><td>${escapeHtml(data?.npm?.integrity_verified ?? "—")}</td></tr>
</table>

<h2>Drift</h2>
<table><tr><th>Field</th><th>Value</th></tr>${driftRows || `<tr><td colspan="2">No snapshot yet.</td></tr>`}</table>

<h2>Alerts against the immutable baseline</h2>
<table><tr><th>Field</th><th>Baseline</th><th>Current</th></tr>${alertRows}</table>

<h2>Recent runs</h2>
<table><tr><th>Scheduled</th><th>Checked</th><th>Trigger</th><th>Status</th><th>Alerts</th><th>Duration</th><th>Error</th></tr>${runRows}</table>

<p class="muted">Machine-readable: <a href="/status.json">/status.json</a> · Health: <a href="/health">/health</a> · Source: <a href="https://github.com/${REPO}">github.com/${REPO}</a></p>
</body>
</html>`;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/health") return json({ ok: true });

    try {
      const payload = await statusPayload();
      if (url.pathname === "/status.json") return json(payload);
      if (url.pathname === "/") {
        return new Response(renderStatus(payload), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (url.pathname === "/status.json") return json({ error: message }, { status: 502 });
      return new Response(`status unavailable: ${message}\n`, { status: 502 });
    }

    return new Response("not found\n", { status: 404 });
  },
};
