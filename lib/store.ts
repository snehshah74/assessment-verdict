import fs from "node:fs";
import path from "node:path";
import type { Decision, EvidenceRecord, Policy, RetryState, Snapshot } from "./engine.ts";

export interface RepoConfig extends Policy {
  tier: number | null; // mirror of Zof's service tier until Zof exposes it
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
interface DB {
  config: Record<string, RepoConfig>;
  items: Record<string, Stored>;
  deliveries: string[];
  audit: AuditEntry[];
}

const DIR = process.env.DATA_DIR || path.join(process.env.TMPDIR || "/tmp", "assessment-verdict");
const FILE = path.join(DIR, "db.json");
export const DEFAULT_CONFIG: RepoConfig = { whenNotAssessed: "block", tier: null, enforcementOn: false };

function load(): DB {
  let db: DB;
  try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return { config: {}, items: {}, deliveries: [], audit: [] }; }
  // Data written before namespaces existed belongs to the server namespace.
  const fix = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.includes("|") ? k : `server|${k}`, v]));
  db.config = fix(db.config); db.items = fix(db.items);
  db.audit = db.audit.map((a) => (a.repo.includes("|") ? a : { ...a, repo: `server|${a.repo}` }));
  return db;
}
function save(db: DB) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE); // atomic replace
}
const sep = "|";
// Everything is stored under a namespace: "server" (webhook mode, one owner), "u:<github id>" (a signed-in
// person) or "a:<random id>" (a visitor trying the sample). Nobody can read another namespace.
function scoped(ns: string) {
  const ck = (repo: string) => `${ns}${sep}${repo}`;
  const ik = (repo: string, pr: number) => `${ns}${sep}${repo}#${pr}`;
  const mine = (k: string) => k.startsWith(ns + sep);
  const repoOf = (k: string) => k.slice(ns.length + 1).replace(/#\d+$/, "");
  return {
    ns,
    getConfig(repo: string): RepoConfig { return { ...DEFAULT_CONFIG, ...load().config[ck(repo)] }; },
    setConfig(repo: string, next: Partial<RepoConfig>, by: string) {
      const db = load();
      const prev = { ...DEFAULT_CONFIG, ...db.config[ck(repo)] };
      const merged = { ...prev, ...next };
      for (const f of ["whenNotAssessed", "tier", "enforcementOn"] as const) {
        if (String(prev[f]) !== String(merged[f])) db.audit.unshift({ at: new Date().toISOString(), repo: ck(repo), field: f, from: String(prev[f]), to: String(merged[f]), by });
      }
      db.config[ck(repo)] = merged;
      save(db);
    },
    get(repo: string, pr: number): Stored | undefined { return load().items[ik(repo, pr)]; },
    put(s: Stored) {
      const db = load();
      const k = ik(s.snapshot.repo, s.snapshot.pr);
      const prev = db.items[k];
      s.history = [...(prev?.history ?? []), { at: s.decidedAt, verdict: s.decision.verdict, hash: s.hash }].slice(-20);
      db.items[k] = s;
      save(db);
    },
    list(repo?: string): Stored[] {
      return Object.entries(load().items).filter(([k, i]) => mine(k) && (!repo || i.snapshot.repo === repo)).map(([, i]) => i).sort((a, b) => a.snapshot.pr - b.snapshot.pr);
    },
    repos(): string[] { return [...new Set(Object.keys(load().items).filter(mine).map(repoOf))]; },
    audit(repo?: string): AuditEntry[] { return load().audit.filter((a) => mine(a.repo) && (!repo || a.repo === ck(repo))).map((a) => ({ ...a, repo: repoOf(a.repo + "#0") })); },
    clear(repo: string) { const db = load(); for (const k of Object.keys(db.items)) if (k.startsWith(ck(repo) + "#")) delete db.items[k]; save(db); },
  };
}
export const storeFor = scoped;
const server = scoped("server");
export const store = {
  ...server,
  seen(deliveryId: string): boolean { return load().deliveries.includes(deliveryId); },
  markSeen(deliveryId: string) { const db = load(); db.deliveries = [deliveryId, ...db.deliveries].slice(0, 500); save(db); },
};

// Items across every namespace that are waiting for a retry that has come due.
export function dueAll(now: number): { ns: string; item: Stored }[] {
  return Object.entries(load().items)
    .filter(([, i]) => i.source === "github" && i.retry.status === "retrying" && i.retry.nextAt <= now)
    .map(([k, item]) => ({ ns: k.slice(0, k.indexOf(sep)), item }));
}
// Remove everything a namespace owns (used when the app is uninstalled).
export function purge(ns: string) {
  const db = load();
  const mine = (k: string) => k.startsWith(ns + sep);
  for (const k of Object.keys(db.items)) if (mine(k)) delete db.items[k];
  for (const k of Object.keys(db.config)) if (mine(k)) delete db.config[k];
  db.audit = db.audit.filter((a) => !mine(a.repo));
  save(db);
}
