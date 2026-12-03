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
scripts/collect.mjs           Node entrypoint used by the Action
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
- cron: "0 12 * * 1"
```

Uruguay is UTC-3 year-round, so this is Monday 09:00 local. Each run commits a snapshot, which also keeps the scheduled workflow active.

## Failure behavior

- A GitHub 403 is recorded as a failed Actions run; it does not overwrite `data/latest.json` or create a false snapshot.
- If the npm tarball, jsDelivr, or GitHub is unavailable, the Action fails and the previous `latest.json` remains.
- A drift produces `data/alerts.json` and opens a GitHub issue.

## Legacy D1 path

The Cloudflare Worker + D1 + Worker-cron implementation was retired because the exact check exceeded the Free CPU limit. `schema.sql` and `scripts/make-seed.mjs` remain for reference; the D1 database is no longer bound to the Worker.
