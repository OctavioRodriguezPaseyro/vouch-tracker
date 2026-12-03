# vouch-tracker

Read-only weekly tracker for the published `vouch-gate` artifact and its GitHub source.

## Architecture

- **GitHub Actions** runs the exact check every Monday at 12:00 UTC (09:00 Uruguay). It downloads the npm tarball, verifies the SHA-512 integrity, unpacks `dist/cli.js` and `README.md`, and compares them with the immutable baseline.
- The Action commits `data/latest.json`, `data/history.jsonl`, and, only on drift, `data/alerts.json`.
- **Cloudflare Worker** serves a thin public status page. It reads the committed JSON from `raw.githubusercontent.com` and renders it. It does not run the check and has no cron.

This split exists because Cloudflare Workers Free allows only 10 ms of CPU per invocation. The exact tarball check measured 41.7 ms; the CDN-optimized version still measured 25.5 ms. GitHub Actions has no such limit, and public-repository minutes are free.

## What it checks

- GitHub `main`: head commit, `package.json` version, README hash.
- npm `latest`: version, tarball integrity (SHA-512), CLI SHA-256, README SHA-256.
- The matching tag: commit, version, README hash, and how many commits `main` is ahead.
- Drift against the immutable baseline, including `same_version_different_commits`.

The baseline is `data/baseline.json`, created once and never overwritten by the workflow.

## Layout

```
.github/workflows/track.yml   weekly exact check + commit + drift issue
.github/workflows/stale.yml   Tuesday staleness check
scripts/collect.mjs           Node entrypoint used by the Action
scripts/test-alert.mjs        synthetic drift check; never writes data/
scripts/check-stale.mjs       fails when the latest snapshot is older than 7 days
scripts/stale-logic.mjs       threshold logic
scripts/test-stale.mjs        synthetic threshold check; never writes data/
scripts/set-github-token.sh   stores the fine-grained PAT as an Actions secret
src/tracker.js                collector (GitHub + npm + tarball hashing)
src/index.js                  Cloudflare Worker status page
data/baseline.json            immutable baseline
data/latest.json              latest snapshot
data/history.jsonl            one line per run
schema.sql, scripts/make-seed.mjs   legacy D1 path, no longer used
```

## Setup

The repository must be public for free Actions minutes, or private with enough included minutes. The data is public anyway.

1. Create `OctavioRodriguezPaseyro/vouch-tracker` and push this repository.
2. Create a fine-grained PAT at <https://github.com/settings/personal-access-tokens/new>:
   - repository access: only `OctavioRodriguezPaseyro/vouch-gate`;
   - **Contents: Read-only**;
   - **Metadata: Read-only**;
   - no write permissions;
   - set an expiration.
3. Save it locally and store it as an Actions secret:

```bash
install -m 600 /dev/null ~/.local/share/vouch-track/github-token
# write the token into that file, then:
./scripts/set-github-token.sh
```

The script runs `gh secret set VOUCH_GITHUB_TOKEN` for the tracker repository. The token is never committed and never stored in the Worker.

4. Run the workflow once manually:

```bash
gh workflow run track.yml --repo OctavioRodriguezPaseyro/vouch-tracker
```

5. Deploy the Worker:

```bash
npm install
npx wrangler deploy
```

No D1 binding, cron trigger, or Worker secret is required.

## Endpoints

- `GET /` — HTML status page.
- `GET /status.json` — latest snapshot and recent runs.
- `GET /health` — `{ "ok": true }`.

## Schedule

GitHub Actions cron is UTC:

```yaml
- cron: "17 12 * * 1"   # Monday 09:17 Uruguay
- cron: "17 12 * * 2"   # Tuesday staleness check
```

The 17-minute offset avoids the top-of-hour window where GitHub schedules are more likely to be delayed or dropped. Each run commits a snapshot, which also keeps the scheduled workflow active. The Tuesday job opens or comments on an issue if `data/latest.json` is older than 7 days; the status page shows the same warning. The 7-day threshold catches a missed Monday run on the following Tuesday instead of waiting another week.

Snapshots record `event`, `schedule`, and `validation`. The temporary `*/5` runs used for scheduled-path validation are marked `validation: true`; only a run with `schedule: "17 12 * * 1"` and `validation: false` counts as a weekly observation.

## Validation

- **Normal run:** `gh workflow run track.yml --repo OctavioRodriguezPaseyro/vouch-tracker`.
- **Synthetic alert:** `gh workflow run track.yml -f mode=test-alert`. It mutates an in-memory copy of the baseline, asserts that the expected drift fields are reported, and exits without touching `data/`, the real baseline, or the history.
- **Synthetic stale check:** `gh workflow run stale.yml -f mode=test-stale`. It tests 1-day, 7-day, and 8-day timestamps in memory; no data is read or written.
- **Staleness:** `gh workflow run stale.yml` checks the age of the latest snapshot.
- **Two scheduled runs:** the workflow must complete twice with `event=schedule` before the deployment is considered closed.
- **Final cron:** after the temporary `*/5` validation, the workflow must be restored to `17 12 * * 1` and a later run must record `schedule: "17 12 * * 1"`.

## Identities

Do not collapse these three labels in reports:

| Identity | Meaning |
|---|---|
| `v0.2.3` | Declared package version |
| `75e437d` | Published tag / npm artifact |
| `35c0d43` + `ddc6a404…` | Exact build used by the OpenCode pilot |

The tracker follows the published npm artifact and tag. The pilot's post-tag build is a separate identity and is not the npm artifact.

## Token permissions

- `GITHUB_TOKEN` (the workflow's own token): `contents: write` and `issues: write`; nothing else.
- `VOUCH_GITHUB_TOKEN` (Actions secret): fine-grained, only `vouch-gate`, **Contents: Read-only** and **Metadata: Read-only**.
- The Cloudflare Worker has no secrets, no D1 binding, and no cron.

## Failure behavior

- A GitHub 403 is recorded as a failed Actions run; it does not overwrite `data/latest.json` or create a false snapshot.
- If the npm tarball, jsDelivr, or GitHub is unavailable, the Action fails and the previous `latest.json` remains.
- A drift produces `data/alerts.json` and opens a GitHub issue.

## Legacy D1 path

The Cloudflare Worker + D1 + Worker-cron implementation was retired because the exact check exceeded the Free CPU limit. `schema.sql` and `scripts/make-seed.mjs` remain for reference; the D1 database is no longer bound to the Worker.
