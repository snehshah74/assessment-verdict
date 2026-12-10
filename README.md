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
- The parser reads reason codes from the check's text using the vendor's published codes. If the wording changes, adjust `parseCheck` in `lib/github.ts`.
- Service tier and owner mapping are not exposed by the check, so tier is a setting and owner is read from the text.
- Storage is one JSON file (`DATA_DIR`). Free hosts erase it on restart.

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

## Multi-user mode (GitHub App)

Without these settings the service is single-owner: one repo, one token, one data store. With a GitHub App,
anyone can sign in, install the app on their own repositories, and see only their own pull requests.

What people get: pull requests arrive by webhook as soon as the release checker posts its check, each one with a verdict, the
reason, who fixes it and the next step; a "Check again now" button; background re-checks for checker-side failures;
settings per repository with an audit log. The app is read-only: it never writes to a repository.

Create the app once (GitHub > Settings > Developer settings > GitHub Apps > New GitHub App):

| Field | Value |
| --- | --- |
| Homepage URL | your Render address |
| Callback URL | `https://<your-address>/api/auth/callback` (GitHub asks for one; sign-in does not use it) |
| Setup URL | `https://<your-address>/api/auth/installed`, tick "Redirect on update" |
| Request user authorization (OAuth) during installation | not ticked |
| Enable Device Flow | ticked (sign-in shows a code to type on github.com, so no sign-in URL ever comes back to this site) |
| Webhook | active, URL `https://<your-address>/api/webhook`, a secret you choose |
| Repository permissions | Checks: read-only. Pull requests: read-only. Metadata: read-only |
| Subscribe to events | Pull request, Check run |
| Where can this app be installed | Any account |

Then generate a private key and a client secret, and set these on the server: `GH_APP_ID`, `GH_APP_SLUG` (the name in the
app's URL), `GH_APP_CLIENT_ID`, `GH_APP_CLIENT_SECRET`, `GH_APP_PRIVATE_KEY` (the .pem), `GH_APP_WEBHOOK_SECRET`, `SESSION_SECRET`.

How data is kept apart: everything is stored under the GitHub installation it came from. A person sees only the installations
GitHub says they can access. Uninstalling the app deletes that installation's data. Tokens are never stored: installation tokens
are minted on demand from the app's key, and the sign-in token lives only in an encrypted, httpOnly cookie.

Limits you should know: the free Render plan sleeps and erases its files on restart, so use a paid disk (or a database) before
real users depend on it. Settings are open to anyone who can access the installation. `npm run e2e` runs the full flow against a
fake GitHub.

## Endpoints
- `GET /`, `/pr/:n?repo=`, `/settings`: pages
- `POST /api/webhook`: GitHub events (503 without a secret, 401 on a bad signature, duplicates ignored)
- `POST /api/assess` (Bearer `API_TOKEN`): send a snapshot, get verdict, reasons, hash
- `GET /api/evidence/:n?repo=`: evidence record and hash
- `GET /api/health`: liveness
- `GET /api/cron/retry` (Bearer `CRON_SECRET`): re-assess due retries, 25 per run (for an external scheduler)
