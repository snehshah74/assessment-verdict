import test from "node:test";
import assert from "node:assert/strict";
import { assess, nextRetry, retryDelayMs, evidenceRecord, evidenceHash, riskOf, DEFAULT_RETRY, type Snapshot, type CheckState } from "../lib/engine.ts";

const base = (over: Partial<Snapshot> = {}): Snapshot => ({
  repo: "o/r", pr: 1, title: "t", headSha: "abc", enforcementOn: false, tier: 2,
  approvals: { required: false, satisfied: true, ownerKnown: true },
  checks: [{ id: "unit", name: "Unit tests", required: true, state: "passed" }], ...over,
});
const block = { whenNotAssessed: "block" as const };
const warn = { whenNotAssessed: "warn" as const };

test("all required checks passed, approvals fine -> authorized", () => {
  assert.equal(assess(base(), block).verdict, "authorized");
});

test("unit tests could not run -> cannot_assess, not denied, not authorized", () => {
  const d = assess(base({ checks: [{ id: "unit", name: "Unit tests", required: true, state: "could_not_run", reason: "capability_unavailable" }] }), block);
  assert.equal(d.verdict, "cannot_assess");
  assert.equal(d.reasons[0].owner, "zof");
});

test("INVARIANT (property): authorized only if every required check passed, over 20000 random snapshots", () => {
  const states: CheckState[] = ["passed", "failed", "could_not_run", "not_run"];
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  let authorized = 0;
  for (let i = 0; i < 20000; i++) {
    const n = Math.floor(rnd() * 4);
    const checks = Array.from({ length: n }, (_, k) => ({ id: `c${k}`, name: `c${k}`, required: rnd() < 0.8, state: pick(states) }));
    const s = base({
      checks, tier: rnd() < 0.3 ? null : Math.floor(rnd() * 4), enforcementOn: rnd() < 0.5,
      approvals: { required: rnd() < 0.5, satisfied: rnd() < 0.5, rejected: rnd() < 0.1, ownerKnown: rnd() < 0.7 },
    });
    for (const p of [block, warn]) {
      const d = assess(s, p);
      if (d.verdict === "authorized") {
        authorized++;
        assert.ok(s.checks.filter((c) => c.required).every((c) => c.state === "passed"), "authorized with a required check not passed");
        assert.ok(s.checks.some((c) => c.required), "authorized with no required check");
        assert.equal(s.tier === null, false, "authorized while the tier is unset");
        assert.ok(!s.approvals.required || (s.approvals.satisfied && s.approvals.ownerKnown && !s.approvals.rejected));
        assert.equal(d.conclusion, "success");
      }
      if (d.verdict !== "authorized") assert.notEqual(d.conclusion, "success");
    }
  }
  assert.ok(authorized > 0, "generator never produced an authorized case");
});

test("warn never turns cannot_assess into authorized; it only changes merge effect", () => {
  const s = base({ enforcementOn: true, checks: [{ id: "u", name: "u", required: true, state: "could_not_run", reason: "capability_unavailable" }] });
  assert.equal(assess(s, block).mergeEffect, "blocks");
  assert.equal(assess(s, block).conclusion, "failure");
  const w = assess(s, warn);
  assert.equal(w.verdict, "cannot_assess");
  assert.equal(w.mergeEffect, "warns");
  assert.equal(w.conclusion, "neutral");
});

test("enforcement off: could-not-assess is non-failing (does not read as a red failure)", () => {
  const s = base({ enforcementOn: false, checks: [{ id: "u", name: "u", required: true, state: "could_not_run", reason: "capability_unavailable" }] });
  assert.equal(assess(s, block).conclusion, "neutral");
});

test("unset tier reads Not rated, never Critical", () => {
  assert.equal(riskOf(null), "Not rated");
  assert.equal(riskOf(0), "Critical");
  assert.equal(assess(base({ tier: null }), block).risk, "Not rated");
});

test("unset tier alone prevents authorization (setup gap, not risk)", () => {
  assert.equal(assess(base({ tier: null }), block).verdict, "cannot_assess");
});

test("failed check is denied even when another check could not run", () => {
  const d = assess(base({ checks: [
    { id: "a", name: "a", required: true, state: "failed" },
    { id: "b", name: "b", required: true, state: "could_not_run", reason: "capability_unavailable" }] }), block);
  assert.equal(d.verdict, "denied");
});

test("unknown reason code is treated as not assessed, never dropped", () => {
  const d = assess(base({ checks: [{ id: "u", name: "u", required: true, state: "could_not_run", reason: "brand_new_code" }] }), block);
  assert.equal(d.verdict, "cannot_assess");
  assert.equal(d.reasons[0].code, "brand_new_code");
});

test("retry: bounded backoff, Zof-side only, stops after max attempts", () => {
  const zof = assess(base({ checks: [{ id: "u", name: "u", required: true, state: "could_not_run", reason: "capability_unavailable" }] }), block);
  const repoSide = assess(base({ checks: [{ id: "u", name: "u", required: true, state: "not_run", reason: "missing_blocking_evidence" }] }), block);
  assert.equal(nextRetry(repoSide, 0, 0).status, "none");
  const r1 = nextRetry(zof, 0, 1000);
  assert.deepEqual(r1, { status: "retrying", attempt: 1, nextAt: 1000 + 30_000 });
  assert.equal(retryDelayMs(2), 60_000);
  assert.equal(retryDelayMs(50), DEFAULT_RETRY.capMs);
  assert.equal(nextRetry(zof, DEFAULT_RETRY.maxAttempts, 0).status, "gave_up");
});

test("evidence hash is stable across exports and changes when the policy in force changes", () => {
  const s = base();
  const d = assess(s, block);
  const h1 = evidenceHash(evidenceRecord(s, d, block));
  const h2 = evidenceHash(evidenceRecord(s, d, block));
  assert.equal(h1, h2);
  const s2 = base({ checks: [{ id: "unit", name: "Unit tests", required: true, state: "could_not_run" }] });
  const hBlock = evidenceHash(evidenceRecord(s2, assess(s2, block), block));
  const hWarn = evidenceHash(evidenceRecord(s2, assess(s2, warn), warn));
  assert.notEqual(hBlock, hWarn);
  assert.equal(evidenceRecord(s, d, block).schemaVersion, 1);
});

import { parseZofCheck } from "../lib/github.ts";
import { trialReplay } from "../lib/replay.ts";

test("parse: Zof check text with capability_unavailable becomes a Zof-side could-not-run unit test", () => {
  const p = parseZofCheck({ name: "Zof / Control", status: "completed", conclusion: "failure", output: { title: "RELEASE BLOCKED: evidence missing", summary: "Why: A check couldn't run. capability_unavailable. No owner is known for these files." } });
  assert.equal(p.checks[0].state, "could_not_run");
  assert.equal(p.checks[0].reason, "capability_unavailable");
  assert.equal(p.ownerKnown, false);
});
test("parse: no Zof check on the commit is missing evidence, never a pass", () => {
  assert.equal(parseZofCheck(undefined).checks[0].state, "not_run");
});
test("parse: red check with no recorded reason is 'unrecorded', not dropped", () => {
  const p = parseZofCheck({ name: "Zof / Control", status: "completed", conclusion: "failure", output: { title: "RELEASE BLOCKED", summary: "" } });
  assert.equal(p.checks[0].reason, "unrecorded");
});
test("replay of the trial: 12 of 12 PRs cannot be assessed and none authorized", () => {
  const all = trialReplay().map((s) => assess(s, block));
  assert.equal(all.length, 12);
  assert.ok(all.every((d) => d.verdict === "cannot_assess"));
});
