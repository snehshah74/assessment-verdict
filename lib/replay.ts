import type { Snapshot } from "./engine.ts";

// Sample data modelled on a real trial run of a small repo. Where Zof recorded a reason code it is used;
// where the Releases list only said "Couldn't check", no reason was recorded, so none is invented.
export function trialReplay(repo = "example-org/example-repo"): Snapshot[] {
  const mk = (pr: number, title: string, reason?: string): Snapshot => ({
    repo, pr, title, headSha: `replay-${pr}`, tier: null, enforcementOn: false,
    approvals: { required: true, satisfied: false, ownerKnown: false },
    checks: [{ id: "unit", name: reason ? "Unit tests" : "Zof / Control", required: true, state: "could_not_run", ...(reason ? { reason } : {}) }],
  });
  return [
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => mk(n, `Real PR #${n} (ended "Couldn't check" in about 15 s)`)),
    mk(8, "T4 safe change", "capability_unavailable"),
    mk(9, "T5 breaks a unit test", "capability_unavailable"),
    mk(10, "Test PR #10", "capability_unavailable"),
    mk(11, "Test PR #11", "capability_unavailable"),
    mk(12, "Test PR #12", "capability_unavailable"),
  ];
}
