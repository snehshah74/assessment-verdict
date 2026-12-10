import { REASONS } from "./reasons.ts";
import type { Check } from "./engine.ts";
import type { Snapshot } from "./engine.ts";

const api = () => process.env.GITHUB_API || "https://api.github.com";
export const CHECK_RUN = process.env.CHECK_NAME || "Zof / Control";

export class GhError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function gh<T>(path: string, token?: string): Promise<T> {
  const res = await fetch(api() + path, {
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (res.ok) return res.json() as Promise<T>;
  const left = res.headers.get("x-ratelimit-remaining");
  if (res.status === 401) throw new GhError(401, token ? "GitHub rejected the token. Check GITHUB_TOKEN on Render." : "GitHub refused the request (401). Set GITHUB_TOKEN on Render and try again.");
  if (res.status === 429 || (res.status === 403 && res.headers.get("retry-after"))) throw new GhError(429, "GitHub asked us to slow down. Wait a minute and press Sync again.");
  if (res.status === 403 && left === "0") throw new GhError(403, `GitHub rate limit reached${token ? "" : " (no token set: only 60 requests an hour)"}. Set GITHUB_TOKEN and try again later.`);
  if (res.status === 403) throw new GhError(403, "GitHub refused access. The token may lack read access to Pull requests and Checks for this repo.");
  if (res.status === 404) throw new GhError(404, "GitHub could not find that repo, or it is private and the token cannot see it.");
  throw new GhError(res.status, `GitHub returned ${res.status}.`);
}

interface CheckRun { name: string; status: string; conclusion: string | null; output?: { title?: string | null; summary?: string | null; text?: string | null } }
export interface ParsedCheck {
  checks: Check[]; ownerKnown: boolean; approvalRequired: boolean; approvalSatisfied: boolean; rejected: boolean;
  enforcementOn: boolean | null; // null = the check text does not say
  codes: string[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Codes that arrive without a per-check section (the "No release policy yet" format and the Audit line).
function checkForCode(code: string): Check | null {
  const mk = (name: string, state: Check["state"]): Check => ({ id: slug(name) || code, name, required: true, state, reason: code });
  switch (code) {
    case "capability_unavailable": case "capability_not_ready": case "unit_no_test_framework": return mk("Unit tests", "could_not_run");
    case "verification_unavailable": case "verification_unparseable": case "context_unavailable": case "approvals_unavailable":
    case "policy_unavailable": case "policy_version_mismatch": return mk("Checker service", "could_not_run");
    case "missing_blocking_evidence": case "no_verification_result": return mk("Required checks", "not_run");
    case "blocking_check_failed": case "verification_contradicted": return mk("Required checks", "failed");
    case "unmapped_files": return mk("System map", "could_not_run");
    case "policy_not_published": return mk("Release policy", "could_not_run");
    default: return null;
  }
}

// Pure parser for the release check run. Tested on real check output (tests/fixtures).
export function parseCheck(run: CheckRun | undefined): ParsedCheck {
  const out: ParsedCheck = { checks: [], ownerKnown: true, approvalRequired: false, approvalSatisfied: true, rejected: false, enforcementOn: null, codes: [] };
  if (!run) {
    out.checks.push({ id: "checker", name: CHECK_RUN, required: true, state: "not_run", reason: "no_check_run", detail: "No release check on this commit." });
    return out;
  }
  const title = run.output?.title ?? "";
  const summary = run.output?.summary ?? "";
  const text = `${title}\n${summary}\n${run.output?.text ?? ""}`;

  if (run.status !== "completed") {
    out.checks.push({ id: "checker", name: CHECK_RUN, required: true, state: "not_run", reason: "no_verification_result", detail: "The check is still running." });
    return out;
  }
  if (/not enforced/i.test(text)) out.enforcementOn = false;
  if (/no owner is known for these files/i.test(text)) out.ownerKnown = false;

  const codes = new Set<string>();
  for (const m of text.matchAll(/reason-codes#([a-z]+(?:_[a-z]+)*)/g)) codes.add(m[1]);
  const audit = text.match(/Reason codes:\s*([^\n]+)/i);
  if (audit) audit[1].split(",").map((c) => c.trim()).filter((c) => /^[a-z]+(_[a-z]+)*$/.test(c)).forEach((c) => codes.add(c));
  out.codes = [...codes];

  // Per-check sections look like: "### ⚠️ Unit tests · Couldn't run"
  const covered = new Set<string>();
  const parts = summary.split(/^### /m).slice(1);
  for (const part of parts) {
    const head = part.split("\n")[0].replace(/^[^\p{L}\p{N}]+/u, "").trim();
    const m = head.match(/^(.+?)\s·\s(.+)$/);
    if (!m) continue; // e.g. "### Why": its codes are handled below
    const [, name, stateRaw] = m;
    const state = stateRaw.toLowerCase();
    const code = part.match(/reason-codes#([a-z]+(?:_[a-z]+)*)/)?.[1];
    if (code) covered.add(code);
    const required = !/\boptional\b/i.test(head);
    const id = slug(name);
    if (/approv/i.test(name)) {
      out.approvalRequired = true;
      if (/^(passed|approved)/.test(state)) out.approvalSatisfied = true; else out.approvalSatisfied = false;
      if (/no owner is known/i.test(part)) out.ownerKnown = false;
      if (/changes requested|rejected/.test(state)) out.rejected = true;
      continue;
    }
    let c: Check;
    if (state.startsWith("passed")) c = { id, name, required, state: "passed" };
    else if (state.startsWith("failed")) c = { id, name, required, state: "failed", reason: code ?? "blocking_check_failed" };
    else if (state.startsWith("not run") || state.startsWith("running")) c = { id, name, required, state: "not_run", reason: code ?? "missing_blocking_evidence" };
    else if (state.startsWith("changed lines")) c = { id, name, required, state: "not_run", reason: code ?? "insufficient_evidence" };
    else if (state.startsWith("couldn't run") || state.startsWith("couldn't check") || state.startsWith("could not")) c = { id, name, required, state: "could_not_run", reason: code ?? "unrecorded" };
    else c = { id, name, required, state: "could_not_run", reason: code ?? "unrecorded" }; // unknown wording never passes
    out.checks.push(c);
  }

  // Codes that no section explains (older format, policy messages, the Audit line).
  for (const code of codes) {
    if (covered.has(code) || REASONS[code]?.kind === "outcome") {
      if (code === "approval_required" || code === "approval_invalid" || code === "approver_authority_unavailable") { out.approvalRequired = true; out.approvalSatisfied = false; }
      if (code === "approval_rejected") { out.approvalRequired = true; out.rejected = true; }
      continue;
    }
    if (out.checks.some((c) => c.reason === code)) continue;
    const c = checkForCode(code);
    if (c) out.checks.push(c);
  }

  if (out.checks.length === 0) {
    if (run.conclusion === "success" || /authorized/i.test(title)) out.checks.push({ id: "checker", name: CHECK_RUN, required: true, state: "passed" });
    else out.checks.push({ id: "checker", name: CHECK_RUN, required: true, state: "could_not_run", reason: "unrecorded" });
  }
  return out;
}

export interface FetchCtx { enforcement: Map<string, boolean | null> }
export const newCtx = (): FetchCtx => ({ enforcement: new Map() });

export async function fetchSnapshot(repo: string, pr: number, token?: string, fallback?: { tier: number | null; enforcementOn: boolean }, ctx: FetchCtx = newCtx()): Promise<Snapshot> {
  const p = await gh<{ title: string; head: { sha: string }; base: { ref: string } }>(`/repos/${repo}/pulls/${pr}`, token);
  const runs = await gh<{ check_runs: CheckRun[] }>(`/repos/${repo}/commits/${p.head.sha}/check-runs?per_page=100`, token);
  const parsed = parseCheck(runs.check_runs.find((r) => r.name === CHECK_RUN));

  // Enforcement: the check text says so when not enforced; otherwise ask the rules API (once per branch), then fall back to the setting.
  let enforcementOn = parsed.enforcementOn ?? fallback?.enforcementOn ?? false;
  if (parsed.enforcementOn === null) {
    if (!ctx.enforcement.has(p.base.ref)) {
      try {
        const rules = await gh<{ type: string; parameters?: { required_status_checks?: { context: string }[] } }[]>(`/repos/${repo}/rules/branches/${p.base.ref}`, token);
        ctx.enforcement.set(p.base.ref, rules.some((r) => r.type === "required_status_checks" && r.parameters?.required_status_checks?.some((c) => c.context === CHECK_RUN)));
      } catch { ctx.enforcement.set(p.base.ref, null); }
    }
    const v = ctx.enforcement.get(p.base.ref);
    if (v !== null && v !== undefined) enforcementOn = v;
  }
  return {
    repo, pr, title: p.title, headSha: p.head.sha, checks: parsed.checks,
    approvals: { required: parsed.approvalRequired, satisfied: parsed.approvalSatisfied, rejected: parsed.rejected, ownerKnown: parsed.ownerKnown },
    tier: fallback?.tier ?? null, enforcementOn,
  };
}

export async function listPulls(repo: string, token?: string, limit = 20): Promise<number[]> {
  const ps = await gh<{ number: number }[]>(`/repos/${repo}/pulls?state=all&per_page=${limit}&sort=created&direction=desc`, token);
  return ps.map((p) => p.number);
}

export interface GhStatus { reachable: boolean; authed: boolean; remaining?: number; limit?: number; login?: string; error?: string }
export async function ghStatus(token?: string): Promise<GhStatus> {
  try {
    const res = await fetch(`${api()}/rate_limit`, { headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (res.status === 401) return { reachable: true, authed: false, error: "token rejected" };
    const j = (await res.json()) as { rate?: { remaining: number; limit: number } };
    return { reachable: true, authed: !!token, remaining: j.rate?.remaining, limit: j.rate?.limit };
  } catch (e) { return { reachable: false, authed: false, error: (e as Error).message }; }
}

export async function pullsForSha(repo: string, sha: string, token?: string): Promise<number[]> {
  const ps = await gh<{ number: number }[]>(`/repos/${repo}/commits/${sha}/pulls`, token);
  return ps.map((p) => p.number);
}
