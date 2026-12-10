import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { fetchSnapshot, ZOF_CHECK } from "@/lib/github.ts";
import { ingest } from "@/lib/pipeline.ts";
import { store } from "@/lib/store.ts";
import { GH_TOKEN, okRepo } from "@/lib/env.ts";
export const dynamic = "force-dynamic";

function signatureOk(body: string, header: string | null, secret: string) {
  if (!header) return false;
  const want = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  const a = Buffer.from(want), b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "WEBHOOK_SECRET not set" }, { status: 503 }); // fail closed
  const body = await req.text();
  if (!signatureOk(body, req.headers.get("x-hub-signature-256"), secret)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const id = req.headers.get("x-github-delivery") ?? "";
  if (id && store.seen(id)) return NextResponse.json({ ok: true, duplicate: true }); // idempotent
  const event = req.headers.get("x-github-event");
  const p = JSON.parse(body);
  const repo: string = p.repository?.full_name ?? "";
  if (!okRepo(repo)) return NextResponse.json({ error: "bad repo" }, { status: 400 });

  let pr: number | undefined;
  if (event === "pull_request" && ["opened", "synchronize", "reopened"].includes(p.action)) pr = p.pull_request?.number;
  if (event === "check_run" && p.check_run?.name === ZOF_CHECK && p.action === "completed") pr = p.check_run?.pull_requests?.[0]?.number;
  if (!pr) { if (id) store.markSeen(id); return NextResponse.json({ ok: true, ignored: event }); }

  const prev = store.get(repo, pr);
  const snap = await fetchSnapshot(repo, pr, GH_TOKEN, store.getConfig(repo));
  const r = ingest(snap, "github", prev && prev.snapshot.headSha === snap.headSha ? prev.attempts : 0);
  if (id) store.markSeen(id);
  return NextResponse.json({ ok: true, pr, verdict: r.decision.verdict, retry: r.retry });
}
