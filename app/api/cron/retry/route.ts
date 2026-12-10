import { NextResponse } from "next/server";
import { runDueRetries } from "@/lib/retry.ts";
import { bearerOk } from "@/lib/env.ts";
export const dynamic = "force-dynamic";
// For an external scheduler. On a server that stays up, the in-process timer in instrumentation.ts does this.
export async function GET(req: Request) {
  if (!bearerOk(req, process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runDueRetries());
}
