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
      : [{ id: "zof", name: "Zof / Control", required: true, state: "could_not_run" }],
  });
  return [
    ...[1, 2, 3, 4, 5, 6].map((n) => early(n, false)),
    early(7, true),
    testPr(8, "T4 safe change"), testPr(9, "T5 breaks a unit test"), testPr(10, "Test PR #10"), testPr(11, "Test PR #11"), testPr(12, "Test PR #12"),
  ];
}
