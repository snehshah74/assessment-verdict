import type { Snapshot } from "./engine.ts";

// Sample data from a real trial run of a small repo. Reason codes are the ones read from the real check
// runs. Where nothing was recorded, none is invented.
export function trialReplay(repo = "example-org/example-repo"): Snapshot[] {
  const base = { repo, tier: null, enforcementOn: false } as const;
  // Observed on a real PR (#8 in the trial): approval needs an owner, the review sign-off has not run,
  // unit tests could not run, and the code review passed.
  const testPr = (pr: number, title: string): Snapshot => ({
    ...base, pr, title, headSha: `replay-${pr}`,
    approvals: { required: true, satisfied: false, ownerKnown: false },
    checks: [
      { id: "signoff", name: "A person signed off the code review", required: true, state: "not_run", reason: "missing_blocking_evidence" },
      { id: "unit", name: "Unit tests", required: true, state: "could_not_run", reason: "capability_unavailable" },
      { id: "review", name: "Code review ran on this commit", required: true, state: "passed" },
    ],
  });
  // Observed on a real PR (#7): "No release policy yet". The first six had no recorded reason.
  const early = (pr: number, withReason: boolean): Snapshot => ({
    ...base, pr, title: `Real PR #${pr} (ended "Couldn't check" in about 15 s)`, headSha: `replay-${pr}`,
    approvals: { required: false, satisfied: true, ownerKnown: true },
    checks: withReason
      ? [{ id: "policy", name: "Release policy", required: true, state: "could_not_run", reason: "policy_not_published" }, { id: "verification", name: "Required checks", required: true, state: "not_run", reason: "no_verification_result" }]
      : [{ id: "checker", name: "Release check", required: true, state: "could_not_run" }],
  });
  return [
    ...[1, 2, 3, 4, 5, 6].map((n) => early(n, false)),
    early(7, true),
    testPr(8, "T4 safe change"), testPr(9, "T5 breaks a unit test"), testPr(10, "Test PR #10"), testPr(11, "Test PR #11"), testPr(12, "Test PR #12"),
  ];
}

// A made-up set that shows every verdict and every kind of owner, for demos and videos.
// Clearly sample data: the repo is fictional and the app labels it as sample.
export function demoSet(repo = "acme/payments-api"): { snap: Snapshot; attempts: number }[] {
  const ok = (id: string, name: string): Snapshot["checks"][number] => ({ id, name, required: true, state: "passed" });
  const mk = (pr: number, title: string, o: Partial<Snapshot> = {}, attempts = 0) => ({
    attempts,
    snap: { repo, pr, title, headSha: `demo-${pr}`, tier: 2, enforcementOn: true, approvals: { required: false, satisfied: true, ownerKnown: true },
      checks: [ok("unit", "Unit tests"), ok("review", "Code review ran on this commit")], ...o } as Snapshot,
  });
  return [
    mk(101, "Add idempotency keys to the refund endpoint", { tier: 1, approvals: { required: true, satisfied: true, ownerKnown: true }, checks: [ok("unit", "Unit tests"), ok("integration", "Integration tests"), ok("review", "Code review ran on this commit")] }),
    mk(102, "Bump lodash to 4.17.21", { tier: 3 }),
    mk(103, "Remove legacy webhook retries", { tier: 1, checks: [ok("unit", "Unit tests"), { id: "integration", name: "Integration tests", required: true, state: "failed", reason: "blocking_check_failed" }] }),
    mk(104, "Raise the refund limit to 10,000", { tier: 0, approvals: { required: true, satisfied: false, ownerKnown: true } }),
    mk(105, "Change currency rounding rules", { tier: 1, checks: [{ id: "unit", name: "Unit tests", required: true, state: "could_not_run", reason: "capability_unavailable" }, ok("review", "Code review ran on this commit")] }),
    mk(106, "Migrate the session store", { tier: 1, checks: [{ id: "policy", name: "Release policy", required: true, state: "could_not_run", reason: "policy_not_published" }, { id: "verification", name: "Required checks", required: true, state: "not_run", reason: "no_verification_result" }] }),
    mk(107, "Rename the billing module", { tier: 2, approvals: { required: true, satisfied: false, ownerKnown: false } }),
    mk(108, "Update the README", { tier: null, checks: [{ id: "checker", name: "Release check", required: true, state: "not_run", reason: "no_check_run" }] }),
    mk(109, "Add a nightly reconciliation job", { tier: 1, checks: [{ id: "unit", name: "Unit tests", required: true, state: "could_not_run", reason: "capability_unavailable" }] }, 5),
    mk(110, "Fix a typo in an error message", { tier: 3 }),
  ];
}
