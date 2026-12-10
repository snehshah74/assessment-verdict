import { createHash } from "node:crypto";
import { reasonOf, type Reason } from "./reasons.ts";

export const SCHEMA_VERSION = 1;

export type CheckState = "passed" | "failed" | "could_not_run" | "not_run";
export interface Check {
  id: string;
  name: string;
  required: boolean;
  state: CheckState;
  reason?: string; // reason code
  detail?: string;
}
export interface Approvals {
  required: boolean;
  satisfied: boolean;
  rejected?: boolean;
  ownerKnown: boolean;
}
export interface Policy {
  whenNotAssessed: "block" | "warn"; // per repo; default block (PRD R4)
}
export interface Snapshot {
  repo: string;
  pr: number;
  title: string;
  headSha: string;
  checks: Check[];
  approvals: Approvals;
  tier: number | null; // null = unset
  enforcementOn: boolean; // is a GitHub ruleset requiring the check
  changedFiles?: string[];
}

export type Assessment = "complete" | "partial" | "not_assessed";
export type Outcome = "pass" | "fail" | "hold";
export type Verdict = "authorized" | "denied" | "awaiting_approval" | "cannot_assess";
export type MergeEffect = "blocks" | "warns" | "none";
export type Conclusion = "success" | "failure" | "neutral" | "action_required";

export interface Decision {
  assessment: Assessment;
  outcome: Outcome;
  verdict: Verdict;
  mergeEffect: MergeEffect;
  conclusion: Conclusion;
  risk: "Not rated" | "Critical" | "High" | "Medium" | "Low";
  reasons: Reason[];
  title: string;
  summary: string;
}

export function riskOf(tier: number | null): Decision["risk"] {
  if (tier === null || tier === undefined) return "Not rated"; // PRD R5
  return (["Critical", "High", "Medium", "Low"] as const)[Math.min(Math.max(tier, 0), 3)];
}

/**
 * The core rule (PRD R1): a verdict of "authorized" is only reachable when every required
 * check passed AND approvals are satisfied. Anything not assessed can never authorize.
 */
export function assess(s: Snapshot, policy: Policy): Decision {
  const required = s.checks.filter((c) => c.required);
  const reasons: Reason[] = [];
  const add = (code: string) => {
    const r = reasonOf(code);
    if (!reasons.some((x) => x.code === r.code)) reasons.push(r);
  };

  const failed = required.filter((c) => c.state === "failed");
  const unassessed = required.filter((c) => c.state === "could_not_run" || c.state === "not_run");
  const passed = required.filter((c) => c.state === "passed");

  failed.forEach((c) => add(c.reason ?? "blocking_check_failed"));
  unassessed.forEach((c) => add(c.reason ?? (c.state === "not_run" ? "missing_blocking_evidence" : "unrecorded")));

  // Setup gaps that stop the checker rating or routing the change count as "not assessed", not "risky".
  if (s.approvals.required && !s.approvals.ownerKnown) add("owner_unmapped");
  if (s.tier === null) add("tier_unset");
  if (s.approvals.rejected) add("approval_rejected");
  else if (s.approvals.required && s.approvals.ownerKnown && !s.approvals.satisfied) add("approval_required");

  const notAssessedReasons = reasons.filter((r) => r.kind === "not_assessed");
  void notAssessedReasons;
  // An unset tier means risk-based rules cannot be evaluated. Today the checker treats it as tier 0
  // (strictest); here it stays non-authorizing (fail closed) but is labelled a setup gap, not "Critical".
  const blockingGap = notAssessedReasons;

  let assessment: Assessment;
  if (required.length === 0 || passed.length === 0 && failed.length === 0) assessment = "not_assessed";
  else if (unassessed.length === 0) assessment = "complete";
  else assessment = "partial";

  let verdict: Verdict;
  let outcome: Outcome;
  if (failed.length > 0 || s.approvals.rejected) {
    verdict = "denied"; outcome = "fail";
  } else if (blockingGap.length > 0 || unassessed.length > 0 || required.length === 0) {
    verdict = "cannot_assess"; outcome = "hold";
  } else if (s.approvals.required && !s.approvals.satisfied) {
    verdict = "awaiting_approval"; outcome = "hold";
  } else {
    verdict = "authorized"; outcome = "pass";
  }

  // Merge effect and the GitHub check conclusion (PRD R4, R6).
  let mergeEffect: MergeEffect = "none";
  let conclusion: Conclusion;
  if (verdict === "authorized") {
    conclusion = "success";
  } else if (verdict === "awaiting_approval") {
    conclusion = "action_required";
    mergeEffect = s.enforcementOn ? "blocks" : "none";
  } else if (verdict === "cannot_assess" && policy.whenNotAssessed === "warn") {
    conclusion = "neutral"; // admin chose warn: visible, does not stop the merge
    mergeEffect = "warns";
  } else if (!s.enforcementOn) {
    conclusion = "neutral"; // enforcement off: GitHub will not stop the merge anyway
    mergeEffect = "none";
  } else {
    conclusion = "failure";
    mergeEffect = "blocks";
  }

  const titles: Record<Verdict, string> = {
    authorized: "RELEASE AUTHORIZED",
    denied: "RELEASE DENIED",
    awaiting_approval: "AWAITING APPROVAL",
    cannot_assess: "COULD NOT ASSESS",
  };
  const owners = [...new Set(blockingGap.map((r) => r.owner))];
  const who = owners.length ? ` Fix owner: ${owners.join(", ")}.` : "";
  const summary =
    verdict === "authorized"
      ? "Every required check passed and approvals are satisfied."
      : verdict === "cannot_assess"
        ? `The release checker could not assess this change. This is not a finding that it is risky.${who}`
        : verdict === "denied"
          ? "A required check failed."
          : "A required approval is missing.";

  return { assessment, outcome, verdict, mergeEffect, conclusion, risk: riskOf(s.tier), reasons, title: titles[verdict], summary };
}

// ---- retries (PRD R3): bounded exponential backoff, checker-side reasons only ----
export interface RetryPolicy { baseMs: number; factor: number; capMs: number; maxAttempts: number }
export const DEFAULT_RETRY: RetryPolicy = { baseMs: 30_000, factor: 2, capMs: 600_000, maxAttempts: 5 };

export function retryDelayMs(attempt: number, p: RetryPolicy = DEFAULT_RETRY): number {
  return Math.min(p.baseMs * p.factor ** Math.max(0, attempt - 1), p.capMs);
}
export type RetryState = { status: "none" } | { status: "retrying"; attempt: number; nextAt: number } | { status: "gave_up"; attempts: number };

export function nextRetry(decision: Decision, attemptsSoFar: number, now: number, p: RetryPolicy = DEFAULT_RETRY): RetryState {
  const checkerSide = decision.verdict === "cannot_assess" && decision.reasons.some((r) => r.kind === "not_assessed" && r.owner === "checker" && r.retry);
  if (!checkerSide) return { status: "none" };
  if (attemptsSoFar >= p.maxAttempts) return { status: "gave_up", attempts: attemptsSoFar };
  return { status: "retrying", attempt: attemptsSoFar + 1, nextAt: now + retryDelayMs(attemptsSoFar + 1, p) };
}

// ---- evidence record (PRD R7): state, reasons and setting are inside the hashed record ----
export interface EvidenceRecord {
  schemaVersion: number;
  repo: string;
  pr: number;
  headSha: string;
  assessment: Assessment;
  outcome: Outcome;
  verdict: Verdict;
  reasons: string[];
  policy: Policy & { enforcementOn: boolean };
  checks: { id: string; required: boolean; state: CheckState; reason?: string }[];
  risk: Decision["risk"];
}

export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

export function evidenceRecord(s: Snapshot, d: Decision, policy: Policy): EvidenceRecord {
  return {
    schemaVersion: SCHEMA_VERSION,
    repo: s.repo, pr: s.pr, headSha: s.headSha,
    assessment: d.assessment, outcome: d.outcome, verdict: d.verdict,
    reasons: d.reasons.map((r) => r.code).sort(),
    policy: { ...policy, enforcementOn: s.enforcementOn },
    checks: s.checks.map((c) => ({ id: c.id, required: c.required, state: c.state, ...(c.reason ? { reason: c.reason } : {}) })),
    risk: d.risk,
  };
}
// The hash covers the decision only. The export time is NOT in it, so exporting twice gives the same hash.
export function evidenceHash(r: EvidenceRecord): string {
  return createHash("sha256").update(canonical(r)).digest("hex");
}
