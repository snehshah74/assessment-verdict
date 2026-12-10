import { randomUUID } from "node:crypto";
import { go } from "@/lib/http.ts";
import { ingest } from "@/lib/pipeline.ts";
import { demoSet, trialReplay } from "@/lib/replay.ts";
import { pruneAnon } from "@/lib/store.ts";
import { getViewer } from "@/lib/viewer.ts";
import { COOKIE, cookieOpts } from "@/lib/session.ts";
import { PLACEHOLDER_REPO } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";
// Sample data. For people it goes to a private sample space, never into their real installation.
export async function POST(req: Request) {
  const demo = (await req.formData().catch(() => null))?.get("set") === "demo";
  const v = await getViewer();
  let ns = v.ns, anon: string | undefined;
  if (v.mode === "app") {
    const have = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(COOKIE.anon + "="))?.split("=")[1];
    anon = have || randomUUID();
    ns = `a:${anon}`;
  }
  const repo = demo ? "acme/payments-api" : PLACEHOLDER_REPO;
  if (ns.startsWith("a:") && (await pruneAnon()) > 500) return go(req, "/?error=" + encodeURIComponent("Sample data is busy right now. Try again in a few minutes."));
  if (demo) for (const d of demoSet(repo)) await ingest(d.snap, "replay", d.attempts, Date.now(), false, ns);
  else for (const s of trialReplay(repo)) await ingest(s, "replay", 0, Date.now(), false, ns);
  const res = go(req, `/?${v.mode === "app" ? "sample=1&" : ""}repo=${encodeURIComponent(repo)}&msg=${encodeURIComponent(demo ? "Loaded 10 demo pull requests." : "Loaded 12 sample pull requests.")}`);
  if (anon) res.cookies.set(COOKIE.anon, anon, cookieOpts(req, 30 * 24 * 3600));
  return res;
}
