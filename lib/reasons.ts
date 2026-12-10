// One table of reasons. Codes marked "from Zof docs" are the codes Zof documents at
// zof.ai/docs/reference/decision-reasons; this table adds owner, retry and fix text (PRD R2).
export type Owner = "zof" | "repo" | "org";
export type ReasonKind = "not_assessed" | "outcome";

export interface Reason {
  code: string;
  kind: ReasonKind;
  owner: Owner;
  retry: boolean; // Zof-side and safe to retry on its own
  plain: string;
  fix: string;
}

const R = (code: string, kind: ReasonKind, owner: Owner, retry: boolean, plain: string, fix: string): Reason => ({
  code, kind, owner, retry, plain, fix,
});

export const REASONS: Record<string, Reason> = Object.fromEntries(
  [
    // Zof-side: could not assess, retried automatically
    R("capability_unavailable", "not_assessed", "zof", true, "The tool that runs this check could not finish it (for unit tests: Zof's sandbox limit).", "Zof retries on its own. If it keeps failing, ask Zof support; an admin can mark the check optional as a last resort."),
    R("verification_unavailable", "not_assessed", "zof", true, "Zof could not reach the verification service.", "Nothing to do. Zof retries."),
    R("approvals_unavailable", "not_assessed", "zof", true, "Zof could not load this pull request's approvals.", "Nothing to do. Zof retries."),
    R("policy_unavailable", "not_assessed", "zof", true, "Zof could not evaluate the release policy.", "Nothing to do. Zof retries."),
    R("policy_version_mismatch", "not_assessed", "zof", true, "The policy engine runs a different version than expected.", "Nothing to do. Zof retries."),
    R("approver_authority_unavailable", "not_assessed", "zof", true, "Zof could not confirm a reviewer's GitHub teams.", "Nothing to do. Zof retries."),
    R("context_unavailable", "not_assessed", "zof", true, "Zof could not read what this change touches.", "Nothing to do. Zof retries."),
    R("capability_not_ready", "not_assessed", "zof", false, "A rule requires a check Zof cannot run yet.", "An admin can make that rule optional until Zof supports it."),
    // Repo-side: could not assess because setup is missing
    R("unmapped_files", "not_assessed", "repo", false, "Some changed files belong to no service in the system map.", "Map those files to a service in System map, or add a zof.yaml."),
    R("unit_no_test_framework", "not_assessed", "repo", false, "No test framework was found in this repo.", "Add or configure a test command."),
    R("missing_blocking_evidence", "not_assessed", "repo", false, "A required check has not reported a result for this commit.", "Run the check, or push a new commit."),
    R("insufficient_evidence", "not_assessed", "repo", false, "A check reported a result that does not meet the rule (for example, changed lines are untested).", "Add tests for the changed lines, then push a new commit."),
    R("no_verification_result", "not_assessed", "repo", false, "No verification run exists for this change yet.", "Wait for verification, or run it."),
    R("policy_not_published", "not_assessed", "org", false, "No release policy has been published.", "An org admin publishes the first release policy."),
    R("owner_unmapped", "not_assessed", "repo", false, "The approval rule needs an owner and none is mapped to these files.", "Map an owner in System map."),
    R("tier_unset", "not_assessed", "repo", false, "The service tier is not set, so risk cannot be rated.", "Set the service tier (0 to 3)."),
    R("unrecorded", "not_assessed", "zof", false, "The check ended \"couldn't check\" and no reason was recorded.", "Ask Zof to record a reason; this is the gap this feature closes."),
    // Outcomes: the check was assessed
    R("blocking_check_failed", "outcome", "repo", false, "A required check ran and failed.", "Fix it and push a new commit."),
    R("verification_contradicted", "outcome", "repo", false, "A result contradicts a required check.", "Fix it and push a new commit."),
    R("approval_required", "outcome", "repo", false, "A required approval is missing.", "An authorized reviewer approves on GitHub."),
    R("verification_unparseable", "not_assessed", "zof", true, "Zof could not read the result of a check it ran.", "Nothing to do. Zof retries."),
    R("no_zof_check", "not_assessed", "org", true, "Zof has not reported on this commit. Its GitHub app may not be installed on this repository, or its check has not run yet.", "Install the Zof GitHub app on this repository, or push a new commit so Zof runs."),
    R("approval_invalid", "outcome", "repo", false, "An approval no longer counts, for example because it was given on an older commit.", "An authorized reviewer approves again on the latest commit."),
    R("approval_rejected", "outcome", "repo", false, "A reviewer requested changes.", "Resolve the review, push a new commit."),
  ].map((r) => [r.code, r]),
);

export function reasonOf(code: string): Reason {
  // Unknown codes are never silently dropped: they count as not assessed (PRD: unknown = non-pass).
  return REASONS[code] ?? R(code, "not_assessed", "zof", false, `Zof reported a reason this service does not know (${code}).`, "Treated as not assessed. Update the reason table.");
}
