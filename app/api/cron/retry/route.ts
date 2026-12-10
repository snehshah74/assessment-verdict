import { NextResponse } from "next/server";
import { fetchSnapshot } from "@/lib/github.ts";
import { ingest } from "@/lib/pipeline.ts";
import { store } from "@/lib/store.ts";
import { GH_TOKEN, bearerOk } from "@/lib/env.ts";
export const dynamic = "force-dynamic";
// Run every minute (Vercel Cron or any scheduler). Re-assesses items whose retry time has come.
export async function GET(req: Request) {
  if (!bearerOk(req, process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const now = Date.now();
  const due = store.list().filter((i) => i.source === "github" && i.retry.status === "retrying" && i.retry.nextAt <= now);
  const done: { repo: string; pr: number; verdict: string; retry: string }[] = [];
  for (const i of due.slice(0, 25)) { // bounded batch per tick
    try {
      const snap = await fetchSnapshot(i.snapshot.repo, i.snapshot.pr, GH_TOKEN, store.getConfig(i.snapshot.repo));
      const r = ingest(snap, "github", i.attempts, now);
      done.push({ repo: r.snapshot.repo, pr: r.snapshot.pr, verdict: r.decision.verdict, retry: r.retry.status });
    } catch { /* leave it due; the next tick tries again */ }
  }
  return NextResponse.json({ due: due.length, processed: done });
}
