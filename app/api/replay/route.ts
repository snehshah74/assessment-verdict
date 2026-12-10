import { NextResponse } from "next/server";
import { ingest } from "@/lib/pipeline.ts";
import { trialReplay } from "@/lib/replay.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
import { parseRepo } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const repo = parseRepo(String(form?.get("repo") ?? "")) ?? DEFAULT_REPO;
  for (const s of trialReplay(repo)) ingest(s, "replay");
  return NextResponse.redirect(new URL(`/?repo=${encodeURIComponent(repo)}&msg=${encodeURIComponent("Loaded 12 sample pull requests.")}`, req.url), 303);
}
