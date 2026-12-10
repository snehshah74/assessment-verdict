import { NextResponse } from "next/server";
import { fetchSnapshot, listPulls } from "@/lib/github.ts";
import { ingest } from "@/lib/pipeline.ts";
import { store } from "@/lib/store.ts";
import { GH_TOKEN, okRepo } from "@/lib/env.ts";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const form = await req.formData();
  const repo = String(form.get("repo") ?? "");
  if (!okRepo(repo)) return NextResponse.json({ error: "repo must look like owner/name" }, { status: 400 });
  const cfg = store.getConfig(repo);
  try {
    for (const n of await listPulls(repo, GH_TOKEN)) ingest(await fetchSnapshot(repo, n, GH_TOKEN, cfg), "github");
  } catch (e) {
    return NextResponse.redirect(new URL(`/?repo=${encodeURIComponent(repo)}&error=${encodeURIComponent((e as Error).message)}`, req.url), 303);
  }
  return NextResponse.redirect(new URL("/?repo=" + encodeURIComponent(repo), req.url), 303);
}
