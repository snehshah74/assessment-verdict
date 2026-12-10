import fs from "node:fs";
import path from "node:path";
import type { Decision, EvidenceRecord, Policy, RetryState, Snapshot } from "./engine.ts";

export interface RepoConfig extends Policy {
  tier: number | null; // mirror of the checker's service tier until it exposes it
  enforcementOn: boolean; // fallback when the rules API cannot be read
}
export interface Stored {
  snapshot: Snapshot;
  decision: Omit<Decision, "reasons"> & { reasons: { code: string; owner: string; kind: string; plain: string; fix: string; retry: boolean }[] };
  evidence: EvidenceRecord;
  hash: string;
  retry: RetryState;
  attempts: number;
  source: "github" | "replay" | "manual";
  decidedAt: string;
  history: { at: string; verdict: string; hash: string }[];
}
export interface AuditEntry { at: string; repo: string; field: string; from: string; to: string; by: string }
export const DEFAULT_CONFIG: RepoConfig = { whenNotAssessed: "block", tier: null, enforcementOn: false };

// Storage is one JSON file (DATA_DIR). Free hosts erase it on restart.
interface Backend {
  getConfig(ns: string, repo: string): Promise<RepoConfig | undefined>;
  saveConfig(ns: string, repo: string, cfg: RepoConfig, audit: AuditEntry[]): Promise<void>;
  getItem(ns: string, repo: string, pr: number): Promise<Stored | undefined>;
  putItem(ns: string, s: Stored): Promise<void>;
  listItems(ns: string, repo?: string): Promise<Stored[]>;
  repoNames(ns: string): Promise<string[]>;
  listAudit(ns: string, repo?: string): Promise<AuditEntry[]>;
  seen(id: string): Promise<boolean>;
  markSeen(id: string): Promise<void>;
  due(now: number, limit: number): Promise<{ ns: string; item: Stored }[]>;
  purge(ns: string): Promise<void>;
  pruneAnon(maxAgeMs: number): Promise<number>; // returns how many anonymous sample spaces remain
}

const mergeHistory = (prev: Stored | undefined, s: Stored) =>
  [...(prev?.history ?? []), { at: s.decidedAt, verdict: s.decision.verdict, hash: s.hash }].slice(-20);

// ---------------------------------------------------------------- file backend
interface DB { config: Record<string, RepoConfig>; items: Record<string, Stored>; deliveries: string[]; audit: (AuditEntry & { ns: string })[] }
const sep = "|";
function fileBackend(): Backend {
  const DIR = process.env.DATA_DIR || path.join(process.env.TMPDIR || "/tmp", "assessment-verdict");
  const FILE = path.join(DIR, "db.json");
  const load = (): DB => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return { config: {}, items: {}, deliveries: [], audit: [] }; } };
  const save = (db: DB) => { fs.mkdirSync(DIR, { recursive: true }); const tmp = FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); };
  const ck = (ns: string, repo: string) => `${ns}${sep}${repo}`;
  const ik = (ns: string, repo: string, pr: number) => `${ns}${sep}${repo}#${pr}`;
  const mine = (ns: string) => (k: string) => k.startsWith(ns + sep);
  return {
    async getConfig(ns, repo) { return load().config[ck(ns, repo)]; },
    async saveConfig(ns, repo, cfg, audit) { const db = load(); db.config[ck(ns, repo)] = cfg; db.audit.unshift(...audit.map((a) => ({ ...a, ns }))); save(db); },
    async getItem(ns, repo, pr) { return load().items[ik(ns, repo, pr)]; },
    async putItem(ns, s) { const db = load(); const k = ik(ns, s.snapshot.repo, s.snapshot.pr); s.history = mergeHistory(db.items[k], s); db.items[k] = s; save(db); },
    async listItems(ns, repo) { return Object.entries(load().items).filter(([k, i]) => mine(ns)(k) && (!repo || i.snapshot.repo === repo)).map(([, i]) => i).sort((a, b) => a.snapshot.pr - b.snapshot.pr); },
    async repoNames(ns) { return [...new Set(Object.entries(load().items).filter(([k]) => mine(ns)(k)).map(([, i]) => i.snapshot.repo))]; },
    async listAudit(ns, repo) { return load().audit.filter((a) => a.ns === ns && (!repo || a.repo === repo)); },
    async seen(id) { return load().deliveries.includes(id); },
    async markSeen(id) { const db = load(); db.deliveries = [id, ...db.deliveries].slice(0, 500); save(db); },
    async due(now, limit) {
      return Object.entries(load().items).filter(([, i]) => i.source === "github" && i.retry.status === "retrying" && i.retry.nextAt <= now).slice(0, limit).map(([k, item]) => ({ ns: k.slice(0, k.indexOf(sep)), item }));
    },
    async purge(ns) { const db = load(); for (const k of Object.keys(db.items)) if (mine(ns)(k)) delete db.items[k]; for (const k of Object.keys(db.config)) if (mine(ns)(k)) delete db.config[k]; db.audit = db.audit.filter((a) => a.ns !== ns); save(db); },
    async pruneAnon(maxAgeMs) {
      const db = load(); const cut = Date.now() - maxAgeMs; const live = new Set<string>();
      for (const [k, i] of Object.entries(db.items)) { if (!k.startsWith("a:")) continue; if (Date.parse(i.decidedAt) < cut) delete db.items[k]; else live.add(k.slice(0, k.indexOf(sep))); }
      save(db); return live.size;
    },
  };
}

let backendP: Promise<Backend> | null = null;
const backend = () => (backendP ??= Promise.resolve(fileBackend()));

// ---------------------------------------------------------------- public API
export function storeFor(ns: string) {
  return {
    ns,
    async getConfig(repo: string): Promise<RepoConfig> { return { ...DEFAULT_CONFIG, ...(await (await backend()).getConfig(ns, repo)) }; },
    async setConfig(repo: string, next: Partial<RepoConfig>, by: string) {
      const b = await backend();
      const prev = { ...DEFAULT_CONFIG, ...(await b.getConfig(ns, repo)) };
      const merged = { ...prev, ...next };
      const audit: AuditEntry[] = [];
      for (const f of ["whenNotAssessed", "tier", "enforcementOn"] as const) {
        if (String(prev[f]) !== String(merged[f])) audit.push({ at: new Date().toISOString(), repo, field: f, from: String(prev[f]), to: String(merged[f]), by });
      }
      await b.saveConfig(ns, repo, merged, audit);
    },
    async get(repo: string, pr: number) { return (await backend()).getItem(ns, repo, pr); },
    async put(s: Stored) { return (await backend()).putItem(ns, s); },
    async list(repo?: string) { return (await backend()).listItems(ns, repo); },
    async repos() { return (await backend()).repoNames(ns); },
    async audit(repo?: string) { return (await backend()).listAudit(ns, repo); },
  };
}
const server = storeFor("server");
export const store = {
  ...server,
  async seen(id: string) { return (await backend()).seen(id); },
  async markSeen(id: string) { return (await backend()).markSeen(id); },
};
export async function dueAll(now: number, limit = 100) { return (await backend()).due(now, limit); }
export async function purge(ns: string) { return (await backend()).purge(ns); }
export async function pruneAnon(maxAgeMs = 24 * 3600_000) { return (await backend()).pruneAnon(maxAgeMs); }
