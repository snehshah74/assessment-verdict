import { store } from "@/lib/store.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
export const dynamic = "force-dynamic";
export default async function Settings({ searchParams }: { searchParams: Promise<{ repo?: string; msg?: string }> }) {
  const sp = await searchParams;
  const repo = sp.repo || DEFAULT_REPO;
  const cfg = store.getConfig(repo);
  const audit = store.audit(repo);
  return (
    <>
      <h1>Settings</h1>
      <p className="mute">Switching to “warn” weakens a control, so it needs the admin token and is written to the audit log below.</p>
      {sp.msg && <p className={sp.msg.startsWith("Saved") ? "ok" : "err"}>{sp.msg}</p>}
      <form className="card" action="/api/settings" method="post">
        <div className="kv">
          <b>Repository</b><input name="repo" defaultValue={repo} />
          <b>When Zof cannot assess</b>
          <select name="whenNotAssessed" defaultValue={cfg.whenNotAssessed}>
            <option value="block">Block (default: fail closed)</option>
            <option value="warn">Warn only (visible, does not stop the merge)</option>
          </select>
          <b>Service tier</b>
          <select name="tier" defaultValue={cfg.tier === null ? "" : String(cfg.tier)}>
            <option value="">Not set (risk reads “Not rated”)</option><option value="0">Tier 0</option><option value="1">Tier 1</option><option value="2">Tier 2</option><option value="3">Tier 3</option>
          </select>
          <b>Enforcement on</b><label><input type="checkbox" name="enforcementOn" defaultChecked={cfg.enforcementOn} /> a GitHub ruleset requires the Zof check (used when the rules API cannot be read)</label>
          <b>Admin token</b><input name="token" type="password" autoComplete="off" />
        </div>
        <p><button>Save</button></p>
      </form>
      <div className="card">
        <h2>Audit log</h2>
        {audit.length === 0 ? <p className="mute">No changes yet.</p> : (
          <table><thead><tr><th>When</th><th>Setting</th><th>From</th><th>To</th><th>By</th></tr></thead>
            <tbody>{audit.map((a, i) => <tr key={i}><td className="mono">{a.at}</td><td>{a.field}</td><td>{a.from}</td><td>{a.to}</td><td>{a.by}</td></tr>)}</tbody></table>
        )}
      </div>
    </>
  );
}
