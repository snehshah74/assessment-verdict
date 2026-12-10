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
export const DEFAULT_CONFIG: RepoConfig = { whenNotAssessed: "block", tier: null, enforcementOn: false };

// Two interchangeable backends behind one interface. Postgres when DATABASE_URL is set (what real users need:
// it survives restarts and handles many writers); a JSON file otherwise (local use and tests).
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

// ---------------------------------------------------------------- postgres backend
async function pgBackend(url: string): Promise<Backend> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url, max: 6, idleTimeoutMillis: 20_000, connectionTimeoutMillis: 10_000 });
  pool.on("error", (e) => console.error("postgres pool:", e.message)); // an idle client dying must not crash the server
  await pool.query(`
    create table if not exists items (
      ns text not null, repo text not null, pr int not null, data jsonb not null, source text not null,
      retry_status text not null default 'none', retry_next_at bigint, decided_at timestamptz not null,
      primary key (ns, repo, pr));
    create index if not exists items_due on items (retry_next_at) where retry_status = 'retrying';
    create index if not exists items_ns on items (ns, repo);
    create table if not exists config (ns text not null, repo text not null, data jsonb not null, primary key (ns, repo));
    create table if not exists audit (id bigserial primary key, ns text not null, repo text not null, at timestamptz not null, field text not null, from_v text, to_v text, by_v text);
    create index if not exists audit_ns on audit (ns, repo, at desc);
    create table if not exists deliveries (id text primary key, at timestamptz not null default now());`);
  const q = <T,>(sql: string, args: unknown[] = []) => pool.query(sql, args).then((r) => r.rows as T[]);
  return {
    async getConfig(ns, repo) { return (await q<{ data: RepoConfig }>("select data from config where ns=$1 and repo=$2", [ns, repo]))[0]?.data; },
    async saveConfig(ns, repo, cfg, audit) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("insert into config (ns, repo, data) values ($1,$2,$3) on conflict (ns, repo) do update set data = excluded.data", [ns, repo, cfg]);
        for (const a of audit) await c.query("insert into audit (ns, repo, at, field, from_v, to_v, by_v) values ($1,$2,$3,$4,$5,$6,$7)", [ns, repo, a.at, a.field, a.from, a.to, a.by]);
        await c.query("commit");
      } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
    },
    async getItem(ns, repo, pr) { return (await q<{ data: Stored }>("select data from items where ns=$1 and repo=$2 and pr=$3", [ns, repo, pr]))[0]?.data; },
    async putItem(ns, s) {
      const prev = (await q<{ data: Stored }>("select data from items where ns=$1 and repo=$2 and pr=$3", [ns, s.snapshot.repo, s.snapshot.pr]))[0]?.data;
      s.history = mergeHistory(prev, s);
      await q(`insert into items (ns, repo, pr, data, source, retry_status, retry_next_at, decided_at) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (ns, repo, pr) do update set data=excluded.data, source=excluded.source, retry_status=excluded.retry_status, retry_next_at=excluded.retry_next_at, decided_at=excluded.decided_at`,
        [ns, s.snapshot.repo, s.snapshot.pr, s, s.source, s.retry.status, s.retry.status === "retrying" ? s.retry.nextAt : null, s.decidedAt]);
    },
    async listItems(ns, repo) { return (await q<{ data: Stored }>(`select data from items where ns=$1 ${repo ? "and repo=$2" : ""} order by repo, pr`, repo ? [ns, repo] : [ns])).map((r) => r.data); },
    async repoNames(ns) { return (await q<{ repo: string }>("select repo from items where ns=$1 group by repo order by max(decided_at) desc", [ns])).map((r) => r.repo); },
    async listAudit(ns, repo) {
      return (await q<{ at: Date; repo: string; field: string; from_v: string; to_v: string; by_v: string }>(`select at, repo, field, from_v, to_v, by_v from audit where ns=$1 ${repo ? "and repo=$2" : ""} order by at desc limit 200`, repo ? [ns, repo] : [ns]))
        .map((r) => ({ at: r.at.toISOString(), repo: r.repo, field: r.field, from: r.from_v, to: r.to_v, by: r.by_v }));
    },
    async seen(id) { return (await q("select 1 from deliveries where id=$1", [id])).length > 0; },
    async markSeen(id) { await q("insert into deliveries (id) values ($1) on conflict do nothing", [id]); await q("delete from deliveries where at < now() - interval '7 days'"); },
    async due(now, limit) { return (await q<{ ns: string; data: Stored }>("select ns, data from items where source='github' and retry_status='retrying' and retry_next_at <= $1 order by retry_next_at limit $2", [now, limit])).map((r) => ({ ns: r.ns, item: r.data })); },
    async purge(ns) { await q("delete from items where ns=$1", [ns]); await q("delete from config where ns=$1", [ns]); await q("delete from audit where ns=$1", [ns]); },
    async pruneAnon(maxAgeMs) {
      await q("delete from items where ns like 'a:%' and decided_at < now() - ($1::bigint * interval '1 millisecond')", [maxAgeMs]);
      return Number((await q<{ n: string }>("select count(distinct ns) as n from items where ns like 'a:%'"))[0]?.n ?? 0);
    },
  };
}

let backendP: Promise<Backend> | null = null;
const backend = () => (backendP ??= process.env.DATABASE_URL ? pgBackend(process.env.DATABASE_URL) : Promise.resolve(fileBackend()));
export const usingDatabase = () => !!process.env.DATABASE_URL;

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
