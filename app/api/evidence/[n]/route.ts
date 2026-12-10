import { NextResponse } from "next/server";
import { storeFor } from "@/lib/store.ts";
import { getViewer } from "@/lib/viewer.ts";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ n: string }> }) {
  const { n } = await ctx.params;
  const repo = new URL(req.url).searchParams.get("repo") ?? "";
  const sp = new URL(req.url).searchParams;
  const s = await storeFor((await getViewer({ sample: sp.get("sample") === "1" })).ns).get(repo, Number(n));
  if (!s) return NextResponse.json({ error: "not found" }, { status: 404 });
  // exportedAt sits OUTSIDE the hashed record, so exporting twice never changes the hash.
  return NextResponse.json({ record: s.evidence, hash: s.hash, hashAlgorithm: "sha256 over canonical JSON of `record`", exportedAt: new Date().toISOString() });
}
