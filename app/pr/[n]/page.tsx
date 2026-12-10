import { storeFor } from "@/lib/store.ts";
import { getViewer } from "@/lib/viewer.ts";
import { notFound } from "next/navigation";
import { LABEL, WHO, COLOR, MERGE } from "@/lib/ui.ts";
export const dynamic = "force-dynamic";

export default async function PR({ params, searchParams }: { params: Promise<{ n: string }>; searchParams: Promise<{ repo?: string; sample?: string; msg?: string; error?: string }> }) {
  const { n } = await params;
  const sp = await searchParams;
  const repo = sp.repo ?? "";
  const sample = sp.sample === "1";
  const v = await getViewer({ sample });
  const s = await storeFor(v.ns).get(repo, Number(n));
  if (!s) notFound();
  const d = s.decision;
  return (
    <>
      <div className="crumb"><a href={`/?repo=${encodeURIComponent(repo)}${sample ? "&sample=1" : ""}`}>Pull requests</a> / <b className="mono">{repo}</b> / #{s.snapshot.pr}</div>
      <h1>{s.snapshot.title}</h1>
      <div className="mono faint">{s.snapshot.headSha.slice(0, 7)}</div>
      {sp.msg && <div className="note ok">{sp.msg}</div>}
      {sp.error && <div className="note err">{sp.error}</div>}
      {s.source === "github" && (
        <div className="row" style={{ margin: "12px 0" }}>
          <a className="btn" href={`https://github.com/${repo}/pull/${s.snapshot.pr}`} target="_blank" rel="noreferrer">Open the pull request</a>
          {v.canSync && <form method="post" action="/api/recheck" style={{ display: "inline" }}><input type="hidden" name="repo" value={repo} /><input type="hidden" name="pr" value={s.snapshot.pr} /><button className="alt">Check again now</button></form>}
        </div>
      )}

      <div className="hero" style={{ ["--c" as string]: COLOR[d.verdict] }}>
        <span className={`chip v-${d.verdict}`}>{LABEL[d.verdict]}</span>
        <div className="t">{d.title}</div>
        <p>{d.summary}</p>
        <div className="facts">
          <div><b>Assessment</b>{d.assessment.replace("_", " ")}</div>
          <div><b>Risk</b>{d.risk}{d.risk === "Not rated" ? " (tier not set)" : ""}</div>
          <div><b>GitHub check</b>{d.conclusion} · {MERGE(d.mergeEffect).toLowerCase()}</div>
          <div><b>Enforcement</b>{s.snapshot.enforcementOn ? "On" : "Off: GitHub will not block this merge"}</div>
        </div>
      </div>

      {s.retry.status !== "none" && (
        <div className="note" style={{ background: "var(--panel2)" }}>
          {s.retry.status === "retrying" ? <>Checker-side failure. Retry {s.retry.attempt} of 5 at <span className="mono">{new Date(s.retry.nextAt).toISOString()}</span>. The server will check again by itself. Nothing for you to do.</> : <>Gave up after {s.retry.attempts} attempts. This needs a person.</>}
        </div>
      )}

      <div className="panel">
        <h2>Why, and who fixes it</h2>
        {d.reasons.length === 0 ? <p className="mute">No reasons: every required check passed.</p> : d.reasons.map((r) => (
          <div className="reason" key={r.code}>
            <div className="top"><h3>{r.plain}</h3><span className={`own ${r.owner}`}>{WHO[r.owner]}</span></div>
            <div className="mono faint">{r.code}</div>
            <div className="step">{r.fix}</div>
          </div>
        ))}
      </div>

      <div className="panel">
        <h2>Checks</h2>
        <table><thead><tr><th>Check</th><th>Required</th><th>State</th><th>Reason</th></tr></thead>
          <tbody>{s.snapshot.checks.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.required ? "yes" : "no"}</td><td><span className={`state s-${c.state}`}>{c.state.replace(/_/g, " ")}</span></td><td className="mono faint">{c.reason ?? "–"}</td></tr>)}</tbody></table>
      </div>

      <div className="panel">
        <h2>Evidence record</h2>
        <div className="row"><span className="hash mono">sha256 {s.hash.slice(0, 16)}…</span><span className="mute">schema v{s.evidence.schemaVersion} · covers decision, reasons and policy in force · export time not hashed</span></div>
        <p><a href={`/api/evidence/${s.snapshot.pr}?repo=${encodeURIComponent(repo)}${sample ? "&sample=1" : ""}`}>Download JSON</a></p>
        <pre className="code">{JSON.stringify(s.evidence, null, 2)}</pre>
      </div>

      <div className="panel">
        <h2>History</h2>
        <ul className="tl">{[...s.history].reverse().map((h, i) => <li key={i}><span className={`chip v-${h.verdict}`}>{LABEL[h.verdict]}</span> <span className="mono faint">{h.at} · {h.hash.slice(0, 10)}</span></li>)}</ul>
      </div>
    </>
  );
}
