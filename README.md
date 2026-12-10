# Assessment verdict

A release verdict that can say "could not assess", and who has to fix it. It implements the idea that a
release gate should never authorize a change it did not assess, while still telling a team clearly what
is missing, who fixes it, and what to do next.

It reads a repo's pull requests and their release-gate check from GitHub, then:

- gives every PR a verdict: Authorized, Denied, Awaiting approval, or Could not assess
- gives every reason an owner (the tool vendor, the repo, or an org admin) and a next step
- retries vendor-side failures with a capped backoff
- offers a per-repo "when it cannot assess" setting: block (default) or warn, admin-only and audit-logged
- shows risk as "Not rated" when the service tier is unset, not "Critical"
- writes an evidence record whose hash covers the decision and the policy in force (export time is not hashed)

## The one rule
Authorized is only reachable when every required check passed, approvals are satisfied and the tier is set.
`tests/engine.test.ts` checks this over 20,000 random inputs.

## What is tested and what is not
- Tested (`npm test`, 15 tests): the engine, the rule above, retry backoff, evidence hash, the check-text parser.
- Exercised locally: webhook signature and duplicate handling, machine API, settings with admin token, evidence export, retry route.
- Not tested against live GitHub. Run "Sync from GitHub" once with a read-only token and check the result.
- The parser reads reason codes from the check's text using the vendor's published codes. If the wording changes, adjust `parseZofCheck` in `lib/github.ts`.
- Service tier and owner mapping are not exposed by the check, so tier is a setting and owner is read from the text.
- Storage is one JSON file (`DATA_DIR`). For real hosting use a persistent disk or replace `lib/store.ts` with a database.

## Run locally

    npm install
    cp .env.example .env.local     # set ADMIN_TOKEN at least
    npm run dev

Open http://localhost:3000 and press "Load sample (12 PRs)".

## Deploy on Render
1. Render dashboard: New, Blueprint, pick this repo. `render.yaml` creates one free web service and generates `ADMIN_TOKEN`, `WEBHOOK_SECRET`, `API_TOKEN` and `CRON_SECRET`.
2. Paste `GITHUB_TOKEN` (fine-grained, read-only: Pull requests, Checks, Metadata, only the repos you want to watch) and set `REPO`.
3. Read the generated `WEBHOOK_SECRET` and `ADMIN_TOKEN` from the service's Environment tab.
4. In the GitHub repo you want to watch: Settings, Webhooks, add `https://<your-service>.onrender.com/api/webhook`, content type JSON, secret = `WEBHOOK_SECRET`, events: Pull requests and Check runs.
5. Open the site and press "Sync from GitHub".

Notes:
- The blueprint uses Render's free plan, which needs no card. The service sleeps after about 15 minutes idle (the next visit takes about a minute to wake it) and its files are erased on every restart or redeploy, so settings, decisions and the audit log reset. Retries only run while it is awake, and a webhook sent while it sleeps may time out. Fine for a demo; use "Sync from GitHub" after it wakes.
- To keep data, set `plan: starter` in `render.yaml`, uncomment the disk and `DATA_DIR` lines (a persistent disk needs a paid instance), or move the store to a database.
- Retries run in the server process every minute (`RETRY_TIMER=off` disables). Run one instance only: the store is a single file.
- To use an external scheduler instead, call `GET /api/cron/retry` with `Authorization: Bearer $CRON_SECRET`.

## Endpoints
- `GET /`, `/pr/:n?repo=`, `/settings`: pages
- `POST /api/webhook`: GitHub events (503 without a secret, 401 on a bad signature, duplicates ignored)
- `POST /api/assess` (Bearer `API_TOKEN`): send a snapshot, get verdict, reasons, hash
- `GET /api/evidence/:n?repo=`: evidence record and hash
- `GET /api/health`: liveness
- `GET /api/cron/retry` (Bearer `CRON_SECRET`): re-assess due retries, 25 per run (for an external scheduler)
