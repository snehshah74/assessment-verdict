import { storeFor } from "@/lib/store.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
import { getViewer } from "@/lib/viewer.ts";
export const dynamic = "force-dynamic";
export default async function Settings({ searchParams }: { searchParams: Promise<{ repo?: string; msg?: string }> }) {
  const sp = await searchParams;
  const v = await getViewer();
  const store = storeFor(v.ns);
  const repo = sp.repo || (v.mode === "single" ? DEFAULT_REPO : (await store.repos())[0] || "");
  const cfg = await store.getConfig(repo);
  const audit = await store.audit(repo);
  return (
    <>
      <div className="crumb">Settings</div>
      <h1>Policy for <span className="mono" style={{ fontSize: 18 }}>{repo}</span></h1>
      <p className="sub">Switching to “warn” weakens a control, so it is written to the audit log with your name.</p>
      {sp.msg && <div className={`note ${sp.msg.startsWith("Saved") ? "ok" : "err"}`}>{sp.msg}</div>}
      <form className="panel" action="/api/settings" method="post">
        <div className="field"><b>Repository</b><input name="repo" defaultValue={repo} /></div>
        <div className="field"><b>When it cannot assess</b>
          <div className="seg">
            <label><input type="radio" name="whenNotAssessed" value="block" defaultChecked={cfg.whenNotAssessed === "block"} /><span>Block (default)</span></label>
            <label><input type="radio" name="whenNotAssessed" value="warn" defaultChecked={cfg.whenNotAssessed === "warn"} /><span>Warn only</span></label>
          </div></div>
        <div className="field"><b>Service tier</b>
          <select name="tier" defaultValue={cfg.tier === null ? "" : String(cfg.tier)}>
            <option value="">Not set (risk reads “Not rated”)</option><option value="0">Tier 0</option><option value="1">Tier 1</option><option value="2">Tier 2</option><option value="3">Tier 3</option>
          </select></div>
        <div className="field"><b>Enforcement on</b><label className="row"><input type="checkbox" name="enforcementOn" defaultChecked={cfg.enforcementOn} /> A GitHub rule requires the check (used when the rules API cannot be read)</label></div>
        {v.mode === "single" && <div className="field"><b>Admin token</b><input name="token" type="password" autoComplete="off" /></div>}
        <div className="row" style={{ paddingTop: 12 }}><button>Save</button></div>
      </form>
      <div className="panel">
        <h2>Audit log</h2>
        {audit.length === 0 ? <p className="mute">No changes yet.</p> : (
          <table><thead><tr><th>When</th><th>Setting</th><th>From</th><th>To</th><th>By</th></tr></thead>
            <tbody>{audit.map((a, i) => <tr key={i}><td className="mono">{a.at}</td><td>{a.field}</td><td>{a.from}</td><td>{a.to}</td><td>{a.by}</td></tr>)}</tbody></table>
        )}
      </div>
    </>
  );
}
