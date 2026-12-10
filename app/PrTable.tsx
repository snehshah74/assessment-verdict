"use client";
import { Fragment, useMemo, useState } from "react";

export interface Row {
  pr: number; title: string; verdict: string; verdictLabel: string; risk: string; merge: string; next: string; href: string;
  reasons: { code: string; owner: string; ownerLabel: string; plain: string; fix: string }[];
}
type Sort = "pr" | "title" | "verdict" | "risk";

export default function PrTable({ rows, colors, labels }: { rows: Row[]; colors: Record<string, string>; labels: Record<string, string> }) {
  const [q, setQ] = useState("");
  const [verdict, setVerdict] = useState("all");
  const [owner, setOwner] = useState("all");
  const [sort, setSort] = useState<{ by: Sort; dir: 1 | -1 }>({ by: "pr", dir: -1 });
  const [open, setOpen] = useState<number | null>(null);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return rows
      .filter((r) => (verdict === "all" || r.verdict === verdict) && (owner === "all" || r.reasons.some((x) => x.owner === owner)) &&
        (!n || `${r.pr} ${r.title} ${r.reasons.map((x) => x.code + x.plain).join(" ")}`.toLowerCase().includes(n)))
      .sort((a, b) => {
        const k = sort.by === "pr" ? a.pr - b.pr : String(a[sort.by]).localeCompare(String(b[sort.by]));
        return k * sort.dir;
      });
  }, [rows, q, verdict, owner, sort]);

  const same = (k: "risk" | "merge" | "next") => rows.length > 1 && rows.every((r) => r[k] === rows[0][k]);
  const hide = { risk: same("risk"), merge: same("merge"), next: same("next") };
  const cols = 3 + (hide.risk ? 0 : 1) + (hide.merge ? 0 : 1) + (hide.next ? 0 : 1);
  const counts = (v: string) => (v === "all" ? rows.length : rows.filter((r) => r.verdict === v).length);
  const th = (by: Sort, label: string) => (
    <th><button className="thbtn" onClick={() => setSort((s) => ({ by, dir: s.by === by ? (s.dir === 1 ? -1 : 1) : 1 }))} aria-label={`Sort by ${label}`}>
      {label}{sort.by === by ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button></th>
  );

  return (
    <div>
      <div className="toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, number or reason" aria-label="Search pull requests" />
        <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Who fixes it">
          <option value="all">Anyone fixes</option><option value="checker">Release checker fixes</option><option value="repo">Repo owner fixes</option><option value="org">Org admin fixes</option>
        </select>
      </div>
      <div className="fchips" role="group" aria-label="Filter by verdict">
        {["all", "cannot_assess", "authorized", "awaiting_approval", "denied"].map((v) => (
          <button key={v} className={`fchip${verdict === v ? " on" : ""}`} onClick={() => setVerdict(v)} style={v !== "all" ? { ["--c" as string]: colors[v] } : undefined} aria-pressed={verdict === v}>
            {v === "all" ? "All" : labels[v]} <b>{counts(v)}</b>
          </button>
        ))}
      </div>
      <table>
        <thead><tr>{th("pr", "#")}{th("title", "Title")}{th("verdict", "Verdict")}{!hide.risk && th("risk", "Risk")}{!hide.merge && <th>Merge</th>}{!hide.next && <th>Next step</th>}</tr></thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={cols} className="mute" style={{ padding: 18 }}>No pull requests match. <button className="linkbtn" onClick={() => { setQ(""); setVerdict("all"); setOwner("all"); }}>Clear filters</button></td></tr>}
          {shown.map((r) => (
            <Fragment key={r.pr}>
              <tr style={{ ["--vc" as string]: colors[r.verdict] }} className={`prow${open === r.pr ? " open" : ""}`} onClick={() => setOpen(open === r.pr ? null : r.pr)} tabIndex={0} aria-expanded={open === r.pr}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(open === r.pr ? null : r.pr); } }}>
                <td className="n">#{r.pr}</td>
                <td>{r.title}</td>
                <td><span className={`chip v-${r.verdict}`}>{r.verdictLabel}</span></td>
                {!hide.risk && <td>{r.risk}</td>}{!hide.merge && <td className="mute">{r.merge}</td>}{!hide.next && <td className="mute">{r.next}</td>}
              </tr>
              {open === r.pr && (
                <tr className="detail"><td colSpan={cols}>
                  {r.reasons.length === 0 ? <p className="mute">Nothing is missing for this pull request.</p> : r.reasons.map((x) => (
                    <div className="dreason" key={x.code}>
                      <span className={`own ${x.owner}`}>{x.ownerLabel}</span> <span className="mono faint">{x.code}</span>
                      <div><b>{x.plain}</b></div><div className="next">{x.fix}</div>
                    </div>
                  ))}
                  <a className="btn" href={r.href}>Open full verdict and evidence</a>
                </td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="mute" style={{ fontSize: 12 }}>Showing {shown.length} of {rows.length}. Click a row to see why and what to do.{(hide.risk || hide.merge) && <> Same for every pull request: {[hide.risk && `risk ${rows[0].risk.toLowerCase()}`, hide.merge && rows[0].merge.toLowerCase()].filter(Boolean).join(", ")}.</>}</p>
    </div>
  );
}
