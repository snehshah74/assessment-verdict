import { REASONS } from "./reasons.ts";
import type { Check, Snapshot } from "./engine.ts";

const API = "https://api.github.com";
export const ZOF_CHECK = "Zof / Control";

async function gh<T>(path: string, token?: string): Promise<T> {
  const res = await fetch(API + path, {
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    cache: "no-store",
  });
  if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") throw new Error("GitHub rate limit reached; set GITHUB_TOKEN");
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  return res.json() as Promise<T>;
}

interface CheckRun { name: string; status: string; conclusion: string | null; output?: { title?: string | null; summary?: string | null; text?: string | null } }

// Pure: turns what GitHub returned into a Snapshot. Tested without network.
export function parseZofCheck(run: CheckRun | undefined): { checks: Check[]; ownerKnown: boolean; approvalRequired: boolean; approvalSatisfied: boolean; rejected: boolean } {
  const out = { checks: [] as Check[], ownerKnown: true, approvalRequired: false, approvalSatisfied: true, rejected: false };
  if (!run) {
    out.checks.push({ id: "zof", name: ZOF_CHECK, required: true, state: "not_run", reason: "missing_blocking_evidence", detail: "No Zof / Control check on this commit." });
    return out;
  }
  const text = [run.output?.title, run.output?.summary, run.output?.text].filter(Boolean).join("\n");
  const codes = [...new Set((text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []).filter((c) => c in REASONS))];
  const has = (c: string) => codes.includes(c);
  const add = (id: string, name: string, state: Check["state"], reason?: string) => out.checks.push({ id, name, required: true, state, reason });

  for (const c of ["capability_unavailable", "capability_not_ready", "unit_no_test_framework"].filter(has)) add("unit", "Unit tests", "could_not_run", c);
  for (const c of ["verification_unavailable", "verification_unparseable", "context_unavailable", "approvals_unavailable", "policy_unavailable", "policy_version_mismatch"].filter(has)) add(c, "Zof service", "could_not_run", c);
  for (const c of ["missing_blocking_evidence", "no_verification_result"].filter(has)) add("evidence", "Required checks", "not_run", c);
  for (const c of ["blocking_check_failed", "verification_contradicted"].filter(has)) add("failed", "Required checks", "failed", c);
  if (has("unmapped_files")) add("map", "System map", "could_not_run", "unmapped_files");
  if (has("policy_not_published")) add("policy", "Release policy", "could_not_run", "policy_not_published");
  if (has("approval_required") || has("approval_invalid") || has("approver_authority_unavailable")) { out.approvalRequired = true; out.approvalSatisfied = false; }
  if (has("approval_rejected")) { out.approvalRequired = true; out.rejected = true; }
  if (/no owner is known for these files/i.test(text)) { out.approvalRequired = true; out.ownerKnown = false; }

  if (out.checks.length === 0) {
    if (/AUTHORIZED/i.test(run.output?.title ?? "") || run.conclusion === "success") add("zof", ZOF_CHECK, "passed");
    else if (run.status !== "completed") add("zof", ZOF_CHECK, "not_run", "no_verification_result");
    else add("zof", ZOF_CHECK, "could_not_run", "unrecorded"); // finished red/neutral with no recorded reason
  }
  return out;
}

export async function fetchSnapshot(repo: string, pr: number, token?: string, fallback?: { tier: number | null; enforcementOn: boolean }): Promise<Snapshot> {
  const p = await gh<{ title: string; head: { sha: string }; base: { ref: string } }>(`/repos/${repo}/pulls/${pr}`, token);
  const [files, runs] = await Promise.all([
    gh<{ filename: string }[]>(`/repos/${repo}/pulls/${pr}/files?per_page=100`, token).catch(() => []),
    gh<{ check_runs: CheckRun[] }>(`/repos/${repo}/commits/${p.head.sha}/check-runs?per_page=100`, token),
  ]);
  const zof = runs.check_runs.find((r) => r.name === ZOF_CHECK);
  const parsed = parseZofCheck(zof);
  let enforcementOn = fallback?.enforcementOn ?? false;
  try {
    const rules = await gh<{ type: string; parameters?: { required_status_checks?: { context: string }[] } }[]>(`/repos/${repo}/rules/branches/${p.base.ref}`, token);
    enforcementOn = rules.some((r) => r.type === "required_status_checks" && r.parameters?.required_status_checks?.some((c) => c.context === ZOF_CHECK));
  } catch { /* keep fallback: rules API needs access */ }
  return {
    repo, pr, title: p.title, headSha: p.head.sha, checks: parsed.checks,
    approvals: { required: parsed.approvalRequired, satisfied: parsed.approvalSatisfied, rejected: parsed.rejected, ownerKnown: parsed.ownerKnown },
    tier: fallback?.tier ?? null, enforcementOn, changedFiles: files.map((f) => f.filename),
  };
}

export async function listPulls(repo: string, token?: string): Promise<number[]> {
  const ps = await gh<{ number: number }[]>(`/repos/${repo}/pulls?state=all&per_page=30&sort=created&direction=desc`, token);
  return ps.map((p) => p.number);
}
