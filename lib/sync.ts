import { fetchSnapshot, gh, listPulls, newCtx } from "./github.ts";
import { ingest } from "./pipeline.ts";
import { storeFor } from "./store.ts";
import { GhError } from "./github.ts";

// Pull the latest pull requests of one repo into a namespace. Stops on auth errors (every call would fail the same way).
export async function syncRepo(ns: string, repo: string, token: string | undefined, limit = 20) {
  const cfg = await storeFor(ns).getConfig(repo);
  const ctx = newCtx();
  let ok = 0;
  const failed: number[] = [];
  let fatal: Error | null = null;
  const numbers = await listPulls(repo, token, limit);
  // A few at a time: fast enough to stay inside a request, gentle enough not to trip GitHub's abuse limits.
  for (let i = 0; i < numbers.length && !fatal; i += 5) {
    await Promise.all(numbers.slice(i, i + 5).map(async (n) => {
      try { await ingest(await fetchSnapshot(repo, n, token, cfg, ctx), "github", 0, Date.now(), false, ns); ok++; }
      catch (e) { if (e instanceof GhError && (e.status === 401 || e.status === 403)) fatal = e; else failed.push(n); }
    }));
  }
  if (fatal) throw fatal; // every call would fail the same way
  return { ok, failed: failed.sort((a, b) => a - b) };
}

export async function installationRepos(token: string): Promise<string[]> {
  const out: { full_name: string; pushed_at?: string | null }[] = [];
  for (let page = 1; page <= 5; page++) { // up to 500 repositories
    const j = await gh<{ repositories: { full_name: string; pushed_at?: string | null }[] }>(`/installation/repositories?per_page=100&page=${page}`, token);
    out.push(...j.repositories);
    if (j.repositories.length < 100) break;
  }
  // Most recently active first, so the repos people care about are synced first.
  return out.sort((a, b) => (b.pushed_at ?? "").localeCompare(a.pushed_at ?? "")).map((r) => r.full_name);
}

export interface RepoResult { repo: string; ok: number; failed: number[]; error?: string }
// Everything an installation can see, three repositories at a time. Reports each repository separately,
// so nothing is skipped silently.
export async function syncInstallation(ns: string, token: string, perRepo = 10, maxRepos = 100): Promise<{ results: RepoResult[]; total: number }> {
  const all = await installationRepos(token);
  const repos = all.slice(0, maxRepos);
  const results: RepoResult[] = [];
  for (let i = 0; i < repos.length; i += 3) {
    await Promise.all(repos.slice(i, i + 3).map(async (repo) => {
      try { const r = await syncRepo(ns, repo, token, perRepo); results.push({ repo, ok: r.ok, failed: r.failed }); }
      catch (e) { results.push({ repo, ok: 0, failed: [], error: (e as Error).message }); }
    }));
  }
  return { results, total: all.length };
}

// One sentence a person can act on.
export function describeSync(r: { results: RepoResult[]; total: number }): string {
  const withPrs = r.results.filter((x) => x.ok > 0);
  const empty = r.results.filter((x) => x.ok === 0 && !x.error && x.failed.length === 0);
  const bad = r.results.filter((x) => x.error || x.failed.length);
  const list = (xs: string[]) => (xs.length > 4 ? `${xs.slice(0, 4).join(", ")} and ${xs.length - 4} more` : xs.join(", "));
  const parts = [`Synced ${withPrs.reduce((n, x) => n + x.ok, 0)} pull requests from ${withPrs.length} of ${r.total} repositories.`];
  if (empty.length) parts.push(`No pull requests yet: ${list(empty.map((x) => x.repo))}.`);
  if (bad.length) parts.push(`Problems: ${list(bad.map((x) => `${x.repo} (${x.error ?? `PR #${x.failed.join(", #")} could not be read`})`))}.`);
  return parts.join(" ");
}

// Webhooks are not retried by GitHub, and a sleeping free host misses them. So when someone opens the
// dashboard and the data is stale, refresh it in the background. One run per namespace at a time.
const lastSync = new Map<string, number>();
const running = new Set<string>();
export function refreshIfStale(ns: string, getToken: () => Promise<string | undefined>, maxAgeMs = 5 * 60_000) {
  if (!ns.startsWith("i:") || running.has(ns) || Date.now() - (lastSync.get(ns) ?? 0) < maxAgeMs) return;
  running.add(ns);
  lastSync.set(ns, Date.now());
  void getToken().then((t) => (t ? syncInstallation(ns, t) : undefined)).catch((e) => console.error("refresh:", (e as Error).message)).finally(() => running.delete(ns));
}
export const markSynced = (ns: string) => lastSync.set(ns, Date.now());
