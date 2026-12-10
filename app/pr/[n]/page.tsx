import { store } from "@/lib/store.ts";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
const LABEL: Record<string, string> = { authorized: "Authorized", denied: "Denied", cannot_assess: "Could not assess", awaiting_approval: "Awaiting approval" };
const WHO: Record<string, string> = { zof: "Zof", repo: "Your repo", org: "Org admin" };

export default async function PR({ params, searchParams }: { params: Promise<{ n: string }>; searchParams: Promise<{ repo?: string }> }) {
  const { n } = await params;
  const repo = (await searchParams).repo ?? "";
  const s = store.get(repo, Number(n));
  if (!s) notFound();
  const d = s.decision;
  return (
    <>
      <p className="mono mute">{repo} · PR #{s.snapshot.pr} · {s.snapshot.headSha.slice(0, 7)}</p>
      <h1>{s.snapshot.title}</h1>
      <div className="card">
        <p className="big"><span className={`pill p-${d.verdict}`}>{LABEL[d.verdict]}</span> &nbsp;{d.title}</p>
        <p>{d.summary}</p>
        <div className="kv">
          <b>Assessment</b><span>{d.assessment.replace("_", " ")}</span>
          <b>Risk</b><span>{d.risk}{d.risk === "Not rated" ? " (service tier is not set)" : ""}</span>
          <b>GitHub check</b><span>conclusion “{d.conclusion}” · {d.mergeEffect === "blocks" ? "stops the merge" : d.mergeEffect === "warns" ? "warns, merge allowed" : "does not stop the merge"}</span>
          <b>Enforcement</b><span>{s.snapshot.enforcementOn ? "On" : "Off: GitHub will not block this merge regardless"}</span>
          <b>Retry</b><span>{s.retry.status === "retrying" ? `Zof-side failure; attempt ${s.retry.attempt}, next ${new Date(s.retry.nextAt).toISOString()}` : s.retry.status === "gave_up" ? `Gave up after ${s.retry.attempts} attempts` : "Not needed"}</span>
        </div>
      </div>
      <div className="card">
        <h2>Why, and who fixes it</h2>
        {d.reasons.length === 0 ? <p className="mute">No reasons: every required check passed.</p> : (
          <table><thead><tr><th>Reason</th><th>Who</th><th>Next step</th></tr></thead>
            <tbody>{d.reasons.map((r) => <tr key={r.code}><td>{r.plain}<div className="mono mute">{r.code}</div></td><td>{WHO[r.owner]}</td><td>{r.fix}</td></tr>)}</tbody></table>
        )}
      </div>
      <div className="card">
        <h2>Checks</h2>
        <table><thead><tr><th>Check</th><th>Required</th><th>State</th><th>Reason</th></tr></thead>
          <tbody>{s.snapshot.checks.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.required ? "yes" : "no"}</td><td>{c.state.replace("_", " ")}</td><td className="mono">{c.reason ?? "–"}</td></tr>)}</tbody></table>
      </div>
      <div className="card">
        <h2>Evidence record</h2>
        <p className="mute">Hash <span className="mono">{s.hash.slice(0, 16)}…</span> covers the decision, reasons and the policy in force (schema v{s.evidence.schemaVersion}). Export time is not hashed, so exporting again gives the same hash.</p>
        <p><a href={`/api/evidence/${s.snapshot.pr}?repo=${encodeURIComponent(repo)}`}>Download JSON</a></p>
        <pre>{JSON.stringify(s.evidence, null, 2)}</pre>
        <h2>History</h2>
        <table><thead><tr><th>When</th><th>Verdict</th><th>Hash</th></tr></thead>
          <tbody>{[...s.history].reverse().map((h, i) => <tr key={i}><td className="mono">{h.at}</td><td>{LABEL[h.verdict]}</td><td className="mono">{h.hash.slice(0, 12)}</td></tr>)}</tbody></table>
      </div>
    </>
  );
}
