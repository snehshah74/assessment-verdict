import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { fetchSnapshot, pullsForSha, CHECK_RUN } from "@/lib/github.ts";
import { ingest } from "@/lib/pipeline.ts";
import { store, storeFor, purge } from "@/lib/store.ts";
import { okRepo } from "@/lib/env.ts";
import { tokenFor } from "@/lib/ghapp.ts";
import { syncInstallation } from "@/lib/sync.ts";
export const dynamic = "force-dynamic";

function signatureOk(body: string, header: string | null, secret: string | undefined) {
  if (!header || !secret) return false;
  const want = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  const a = Buffer.from(want), b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

// One endpoint for both modes. A delivery signed with the GitHub App's secret belongs to that installation's
// namespace; one signed with WEBHOOK_SECRET belongs to the single-owner namespace.
async function handle(req: Request) {
  const body = await req.text();
  const sig = req.headers.get("x-hub-signature-256");
  const fromApp = signatureOk(body, sig, process.env.GH_APP_WEBHOOK_SECRET);
  const fromOwner = !fromApp && signatureOk(body, sig, process.env.WEBHOOK_SECRET);
  if (!process.env.GH_APP_WEBHOOK_SECRET && !process.env.WEBHOOK_SECRET) return NextResponse.json({ error: "no webhook secret is set" }, { status: 503 }); // fail closed
  if (!fromApp && !fromOwner) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  const id = req.headers.get("x-github-delivery") ?? "";
  if (id && (await store.seen(id))) return NextResponse.json({ ok: true, duplicate: true }); // idempotent
  const event = req.headers.get("x-github-event");
  const p = JSON.parse(body);
  const instId: number | undefined = fromApp ? p.installation?.id : undefined;
  if (fromApp && !instId) return NextResponse.json({ error: "no installation in payload" }, { status: 400 });
  const ns = fromApp ? `i:${instId}` : "server";
  const done = async (x: object) => { if (id) await store.markSeen(id); return NextResponse.json({ ok: true, ...x }); };

  // Install lifecycle: fill the dashboard as soon as the app is installed; forget everything when it is removed.
  if (fromApp && event === "installation" && p.action === "deleted") { await purge(ns); return await done({ purged: ns }); }
  if (fromApp && ((event === "installation" && p.action === "created") || (event === "installation_repositories" && p.action === "added"))) {
    void tokenFor(ns).then((t) => (t ? syncInstallation(ns, t) : undefined)).catch((e) => console.error("backfill:", (e as Error).message));
    return await done({ backfill: ns });
  }

  const repo: string = p.repository?.full_name ?? "";
  if (!okRepo(repo)) return await done({ ignored: event });
  let prs: number[] = [];
  if (event === "pull_request" && ["opened", "synchronize", "reopened", "ready_for_review"].includes(p.action)) prs = [p.pull_request?.number];
  if (event === "check_run" && p.check_run?.name === CHECK_RUN && p.action === "completed") {
    prs = (p.check_run?.pull_requests ?? []).map((x: { number: number }) => x.number);
    if (prs.length === 0 && p.check_run?.head_sha) prs = await pullsForSha(repo, p.check_run.head_sha, await tokenFor(ns)).catch(() => []); // forks
  }
  prs = prs.filter(Boolean);
  if (prs.length === 0) return await done({ ignored: event });

  const token = await tokenFor(ns);
  const s = storeFor(ns);
  const out: { pr: number; verdict: string }[] = [];
  for (const pr of prs) {
    const prev = await s.get(repo, pr);
    const snap = await fetchSnapshot(repo, pr, token, await s.getConfig(repo));
    const r = await ingest(snap, "github", prev && prev.snapshot.headSha === snap.headSha ? prev.attempts : 0, Date.now(), false, ns);
    out.push({ pr, verdict: r.decision.verdict });
  }
  return await done({ ns, results: out });
}

export async function POST(req: Request) {
  try { return await handle(req); }
  catch (e) {
    // Not marked as seen, so GitHub's "Redeliver" button works. The message shows in Recent Deliveries.
    console.error("webhook:", (e as Error).message);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
