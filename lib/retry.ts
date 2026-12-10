import { fetchSnapshot } from "./github.ts";
import { ingest } from "./pipeline.ts";
import { dueAll, storeFor } from "./store.ts";
import { tokenFor } from "./ghapp.ts";

// Re-assess items whose retry time has come, in every namespace. Bounded batch per run.
export async function runDueRetries(now = Date.now(), limit = 25) {
  const due = await dueAll(now, limit);
  const processed: { ns: string; repo: string; pr: number; verdict: string; retry: string }[] = [];
  for (const { ns, item } of due.slice(0, limit)) {
    try {
      const snap = await fetchSnapshot(item.snapshot.repo, item.snapshot.pr, await tokenFor(ns), await storeFor(ns).getConfig(item.snapshot.repo));
      const r = await ingest(snap, "github", item.attempts, now, false, ns);
      processed.push({ ns, repo: r.snapshot.repo, pr: r.snapshot.pr, verdict: r.decision.verdict, retry: r.retry.status });
    } catch { /* stays due; the next run tries again */ }
  }
  return { due: due.length, processed };
}
