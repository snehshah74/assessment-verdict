import { go } from "@/lib/http.ts";
import { getViewer } from "@/lib/viewer.ts";
import { tokenFor } from "@/lib/ghapp.ts";
import { fetchSnapshot } from "@/lib/github.ts";
import { ingest } from "@/lib/pipeline.ts";
import { storeFor } from "@/lib/store.ts";
import { parseRepo } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";

// "Check again now": re-reads one pull request from GitHub and re-decides it.
export async function POST(req: Request) {
  const f = await req.formData();
  const repo = parseRepo(String(f.get("repo") ?? "")) ?? "";
  const pr = Number(f.get("pr"));
  const to = (k: string, t: string) => go(req, `/pr/${pr}?repo=${encodeURIComponent(repo)}&${k}=${encodeURIComponent(t)}`);
  const v = await getViewer();
  const s = storeFor(v.ns);
  if (!repo || !pr || !v.canSync || !(await s.get(repo, pr))) return go(req, "/?error=" + encodeURIComponent("Nothing to re-check."));
  try {
    const prev = (await s.get(repo, pr))!;
    const snap = await fetchSnapshot(repo, pr, await tokenFor(v.ns), await s.getConfig(repo));
    const r = await ingest(snap, "github", prev.snapshot.headSha === snap.headSha ? prev.attempts : 0, Date.now(), false, v.ns);
    return to("msg", r.hash === prev.hash ? "Checked again: nothing has changed." : `Checked again: now ${r.decision.verdict.replace("_", " ")}.`);
  } catch (e) { return to("error", (e as Error).message); }
}
