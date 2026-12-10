import { assess, evidenceHash, evidenceRecord, nextRetry, type Snapshot } from "./engine.ts";
import { storeFor, type Stored } from "./store.ts";

// One idempotent step: same snapshot + same policy -> same stored decision and same hash.
export async function ingest(s: Snapshot, source: Stored["source"], attemptsSoFar = 0, now = Date.now(), redecide = false, ns = "server"): Promise<Stored> {
  const store = storeFor(ns);
  const cfg = await store.getConfig(s.repo);
  const snap: Snapshot = { ...s, tier: s.tier ?? cfg.tier, enforcementOn: s.enforcementOn || cfg.enforcementOn };
  const policy = { whenNotAssessed: cfg.whenNotAssessed };
  const decision = assess(snap, policy);
  const evidence = evidenceRecord(snap, decision, policy);
  const prev = await store.get(s.repo, s.pr);
  // A settings change re-decides but must not burn a retry attempt or move the retry time.
  // Background retries need a token the server can mint: the owner token, or a GitHub App installation token.
  const retry = !(ns === "server" || ns.startsWith("i:")) ? { status: "none" as const } : redecide && prev ? (decision.verdict === "cannot_assess" ? prev.retry : { status: "none" as const }) : nextRetry(decision, attemptsSoFar, now);
  const stored: Stored = {
    snapshot: snap,
    decision: { ...decision, reasons: decision.reasons.map((r) => ({ code: r.code, owner: r.owner, kind: r.kind, plain: r.plain, fix: r.fix, retry: r.retry })) },
    evidence, hash: evidenceHash(evidence), retry,
    attempts: !redecide && retry.status === "retrying" ? attemptsSoFar + 1 : attemptsSoFar,
    source, decidedAt: new Date(now).toISOString(), history: [],
  };
  await store.put(stored);
  return (await store.get(snap.repo, snap.pr))!;
}
