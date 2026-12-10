import { fetchSnapshot, gh, listPulls, newCtx } from "./github.ts";
import { ingest } from "./pipeline.ts";
import { storeFor } from "./store.ts";
import { GhError } from "./github.ts";

// Pull the latest pull requests of one repo into a namespace. Stops on auth errors (every call would fail the same way).
export async function syncRepo(ns: string, repo: string, token: string | undefined, limit = 20) {
  const cfg = storeFor(ns).getConfig(repo);
  const ctx = newCtx();
  let ok = 0;
  const failed: number[] = [];
  let fatal: Error | null = null;
  const numbers = await listPulls(repo, token, limit);
  // A few at a time: fast enough to stay inside a request, gentle enough not to trip GitHub's abuse limits.
  for (let i = 0; i < numbers.length && !fatal; i += 5) {
    await Promise.all(numbers.slice(i, i + 5).map(async (n) => {
      try { ingest(await fetchSnapshot(repo, n, token, cfg, ctx), "github", 0, Date.now(), false, ns); ok++; }
      catch (e) { if (e instanceof GhError && (e.status === 401 || e.status === 403)) fatal = e; else failed.push(n); }
    }));
  }
  if (fatal) throw fatal; // every call would fail the same way
  return { ok, failed: failed.sort((a, b) => a - b) };
}

export async function installationRepos(token: string): Promise<string[]> {
  const j = await gh<{ repositories: { full_name: string }[] }>("/installation/repositories?per_page=100", token);
  return j.repositories.map((r) => r.full_name);
}

// Everything an installation can see. Capped so one install cannot starve the server.
export async function syncInstallation(ns: string, token: string, perRepo = 10, maxRepos = 25) {
  let prs = 0, repos = 0;
  const failed: string[] = [];
  for (const repo of (await installationRepos(token)).slice(0, maxRepos)) {
    try { prs += (await syncRepo(ns, repo, token, perRepo)).ok; repos++; } catch { failed.push(repo); }
  }
  return { repos, prs, failed };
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
