import { fetchSnapshot } from "./github.ts";
import { ingest } from "./pipeline.ts";
import { store } from "./store.ts";

// Re-assess items whose retry time has come. Bounded batch per run.
export async function runDueRetries(now = Date.now(), limit = 25) {
  const due = store.list().filter((i) => i.source === "github" && i.retry.status === "retrying" && i.retry.nextAt <= now);
  const processed: { repo: string; pr: number; verdict: string; retry: string }[] = [];
  for (const i of due.slice(0, limit)) {
    try {
      const snap = await fetchSnapshot(i.snapshot.repo, i.snapshot.pr, process.env.GITHUB_TOKEN, store.getConfig(i.snapshot.repo));
      const r = ingest(snap, "github", i.attempts, now);
      processed.push({ repo: r.snapshot.repo, pr: r.snapshot.pr, verdict: r.decision.verdict, retry: r.retry.status });
    } catch { /* stays due; the next run tries again */ }
  }
  return { due: due.length, processed };
}
