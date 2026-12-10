import { randomUUID } from "node:crypto";
import { go } from "@/lib/http.ts";
import { ingest } from "@/lib/pipeline.ts";
import { trialReplay } from "@/lib/replay.ts";
import { getViewer } from "@/lib/viewer.ts";
import { COOKIE, cookieOpts } from "@/lib/session.ts";
import { PLACEHOLDER_REPO } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";
// Sample data. For people it goes to a private sample space, never into their real installation.
export async function POST(req: Request) {
  const v = await getViewer();
  let ns = v.ns, anon: string | undefined;
  if (v.mode === "app") {
    const have = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(COOKIE.anon + "="))?.split("=")[1];
    anon = have || randomUUID();
    ns = `a:${anon}`;
  }
  for (const s of trialReplay(PLACEHOLDER_REPO)) ingest(s, "replay", 0, Date.now(), false, ns);
  const res = go(req, `/?${v.mode === "app" ? "sample=1&" : ""}repo=${encodeURIComponent(PLACEHOLDER_REPO)}&msg=${encodeURIComponent("Loaded 12 sample pull requests.")}`);
  if (anon) res.cookies.set(COOKIE.anon, anon, cookieOpts(req, 30 * 24 * 3600));
  return res;
}
