import { fetchSnapshot } from "./github.ts";
import { ingest } from "./pipeline.ts";
import { dueAll, storeFor } from "./store.ts";
import { tokenFor } from "./ghapp.ts";
import { DEFAULT_RETRY, retryDelayMs } from "./engine.ts";

// Re-assess items whose retry time has come, in every namespace. Bounded batch per run.
export async function runDueRetries(now = Date.now(), limit = 25) {
  const due = await dueAll(now, limit);
  const processed: { ns: string; repo: string; pr: number; verdict: string; retry: string }[] = [];
  for (const { ns, item } of due) {
    const store = storeFor(ns);
    try {
      const snap = await fetchSnapshot(item.snapshot.repo, item.snapshot.pr, await tokenFor(ns), await store.getConfig(item.snapshot.repo));
      const r = await ingest(snap, "github", item.attempts, now, false, ns);
      processed.push({ ns, repo: r.snapshot.repo, pr: r.snapshot.pr, verdict: r.decision.verdict, retry: r.retry.status });
    } catch {
      // The fetch itself failed (repo deleted, access removed, GitHub down). Count it as an attempt,
      // so a pull request that can never be fetched stops being tried instead of looping every minute.
      const attempts = item.attempts + 1;
      const retry = attempts >= DEFAULT_RETRY.maxAttempts
        ? { status: "gave_up" as const, attempts }
        : { status: "retrying" as const, attempt: attempts + 1, nextAt: now + retryDelayMs(attempts + 1) };
      await store.put({ ...item, attempts, retry }).catch(() => {});
    }
  }
  return { due: due.length, processed };
}
