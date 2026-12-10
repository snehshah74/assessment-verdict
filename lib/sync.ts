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
  for (const n of await listPulls(repo, token, limit)) {
    try { ingest(await fetchSnapshot(repo, n, token, cfg, ctx), "github", 0, Date.now(), false, ns); ok++; }
    catch (e) { if (e instanceof GhError && (e.status === 401 || e.status === 403)) throw e; failed.push(n); }
  }
  return { ok, failed };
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
