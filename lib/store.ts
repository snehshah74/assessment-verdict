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
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return { config: {}, items: {}, deliveries: [], audit: [] }; }
}
function save(db: DB) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE); // atomic replace
}
const key = (repo: string, pr: number) => `${repo}#${pr}`;

export const store = {
  getConfig(repo: string): RepoConfig { return { ...DEFAULT_CONFIG, ...load().config[repo] }; },
  setConfig(repo: string, next: Partial<RepoConfig>, by: string) {
    const db = load();
    const prev = { ...DEFAULT_CONFIG, ...db.config[repo] };
    const merged = { ...prev, ...next };
    for (const f of ["whenNotAssessed", "tier", "enforcementOn"] as const) {
      if (String(prev[f]) !== String(merged[f])) db.audit.unshift({ at: new Date().toISOString(), repo, field: f, from: String(prev[f]), to: String(merged[f]), by });
    }
    db.config[repo] = merged;
    save(db);
  },
  get(repo: string, pr: number): Stored | undefined { return load().items[key(repo, pr)]; },
  put(s: Stored) {
    const db = load();
    const k = key(s.snapshot.repo, s.snapshot.pr);
    const prev = db.items[k];
    s.history = [...(prev?.history ?? []), { at: s.decidedAt, verdict: s.decision.verdict, hash: s.hash }].slice(-20);
    db.items[k] = s;
    save(db);
  },
  list(repo?: string): Stored[] {
    return Object.values(load().items).filter((i) => !repo || i.snapshot.repo === repo).sort((a, b) => a.snapshot.pr - b.snapshot.pr);
  },
  repos(): string[] { return [...new Set(Object.values(load().items).map((i) => i.snapshot.repo))]; },
  seen(deliveryId: string): boolean { return load().deliveries.includes(deliveryId); },
  markSeen(deliveryId: string) { const db = load(); db.deliveries = [deliveryId, ...db.deliveries].slice(0, 500); save(db); },
  audit(repo?: string): AuditEntry[] { return load().audit.filter((a) => !repo || a.repo === repo); },
  clear(repo: string) { const db = load(); for (const k of Object.keys(db.items)) if (k.startsWith(repo + "#")) delete db.items[k]; save(db); },
};
