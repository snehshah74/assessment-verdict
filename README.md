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

## Two ways to run it
**1. Static browser demo (Cloudflare Pages, no server).** Same engine, sample data, no GitHub connection, settings not protected.

    npm install
    npm run build:static      # writes dist/

Cloudflare Pages: connect the repo, build command `npm run build:static`, output directory `dist`.
Or drag the built `dist` folder into Pages, or run `npx wrangler pages deploy dist`.

**2. Full service (Next.js, runs on Railway or any server that stays up).**

    npm install
    cp .env.example .env.local     # set ADMIN_TOKEN at least
    npm run dev

### Deploy on Railway
1. New project, Deploy from GitHub repo, pick this repo. `railway.json` sets the build, start and health check.
2. Add a Volume to the service and mount it at `/data`. Set `DATA_DIR=/data` so settings, decisions and the audit log survive restarts.
3. Set variables from `.env.example`: `ADMIN_TOKEN`, `WEBHOOK_SECRET`, `API_TOKEN`, `GITHUB_TOKEN` (fine-grained, read-only: Pull requests, Checks, Metadata, only the repos you want), `REPO`.
4. Generate a public domain under Settings, Networking.
5. In the GitHub repo you want to watch: Settings, Webhooks, add `https://<your-domain>/api/webhook`, content type JSON, secret = `WEBHOOK_SECRET`, events: Pull requests and Check runs.
6. Open the site, press "Sync from GitHub".

Retries run in the server process every minute (set `RETRY_TIMER=off` to disable). Run a single instance: the store is one file, so do not scale to several replicas without moving to a database.

On Vercel the in-process timer is skipped; `vercel.json` schedules `/api/cron/retry` instead, and Vercel's disk is temporary, so add a database first.

## Endpoints
- `GET /`, `/pr/:n?repo=`, `/settings`: pages
- `POST /api/webhook`: GitHub events (503 without a secret, 401 on a bad signature, duplicates ignored)
- `POST /api/assess` (Bearer `API_TOKEN`): send a snapshot, get verdict, reasons, hash
- `GET /api/evidence/:n?repo=`: evidence record and hash
- `GET /api/health`: liveness
- `GET /api/cron/retry` (Bearer `CRON_SECRET`): re-assess due retries, 25 per run (for external schedulers)
