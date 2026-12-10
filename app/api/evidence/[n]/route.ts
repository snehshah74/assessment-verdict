import { NextResponse } from "next/server";
import { store } from "@/lib/store.ts";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ n: string }> }) {
  const { n } = await ctx.params;
  const repo = new URL(req.url).searchParams.get("repo") ?? "";
  const s = store.get(repo, Number(n));
  if (!s) return NextResponse.json({ error: "not found" }, { status: 404 });
  // exportedAt sits OUTSIDE the hashed record, so exporting twice never changes the hash.
  return NextResponse.json({ record: s.evidence, hash: s.hash, hashAlgorithm: "sha256 over canonical JSON of `record`", exportedAt: new Date().toISOString() });
}
