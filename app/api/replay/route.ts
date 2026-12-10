import { NextResponse } from "next/server";
import { ingest } from "@/lib/pipeline.ts";
import { trialReplay } from "@/lib/replay.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  for (const s of trialReplay(DEFAULT_REPO)) ingest(s, "replay");
  return NextResponse.redirect(new URL("/?repo=" + encodeURIComponent(DEFAULT_REPO), req.url), 303);
}
