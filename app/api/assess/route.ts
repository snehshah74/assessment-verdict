import { NextResponse } from "next/server";
import { ingest } from "@/lib/pipeline.ts";
import { bearerOk } from "@/lib/env.ts";
import type { Snapshot } from "@/lib/engine.ts";
export const dynamic = "force-dynamic";
// Machine API: POST a Snapshot, get the decision and the evidence hash back.
export async function POST(req: Request) {
  if (!bearerOk(req, process.env.API_TOKEN)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const s = (await req.json()) as Snapshot;
  if (!s?.repo || !s?.pr || !Array.isArray(s.checks)) return NextResponse.json({ error: "bad snapshot" }, { status: 400 });
  const r = await ingest(s, "manual");
  return NextResponse.json({ verdict: r.decision.verdict, assessment: r.decision.assessment, outcome: r.decision.outcome, mergeEffect: r.decision.mergeEffect, conclusion: r.decision.conclusion, reasons: r.decision.reasons, hash: r.hash, retry: r.retry });
}
