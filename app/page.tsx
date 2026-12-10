import { store } from "@/lib/store.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
import { LABEL, WHO, COLOR, MERGE } from "@/lib/ui.ts";
import { getStatus } from "@/lib/status.ts";
import { PLACEHOLDER_REPO } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ repo?: string; error?: string; msg?: string }> }) {
  const sp = await searchParams;
  const repo = sp.repo || DEFAULT_REPO;
  const items = store.list(repo);
  const total = items.length;
  const count = (v: string) => items.filter((i) => i.decision.verdict === v).length;
  const na = count("cannot_assess");
  const blocks = items.filter((i) => i.decision.mergeEffect === "blocks").length;
  const gaps = new Map<string, { code: string; owner: string; fix: string; plain: string; n: number }>();
  for (const i of items) for (const r of i.decision.reasons) if (r.kind === "not_assessed") { const g = gaps.get(r.code) ?? { ...r, n: 0 }; g.n++; gaps.set(r.code, g); }
  const cfg = store.getConfig(repo);
  const status = await getStatus();
  const pct = (n: number) => (total ? (n / total) * 100 : 0);

  return (
    <>
      <div className="crumb">Repository</div>
      <h1 className="mono" style={{ fontSize: 20 }}>{repo}</h1>
      <p className="sub">Every pull request gets a verdict. When it could not be assessed, you see who fixes it and what to do.</p>
      {sp.error && <div className="note err">{sp.error}</div>}
      {sp.msg && <div className="note ok">{sp.msg}</div>}
      <form method="post" className="row">
        <input name="repo" defaultValue={repo === PLACEHOLDER_REPO ? "" : repo} placeholder="owner/name or a GitHub URL" size={36} aria-label="Repository" required />
        <button formAction="/api/sync">Sync from GitHub</button>
        <button formAction="/api/replay" className="alt" formNoValidate>Load sample (12 PRs)</button>
      </form>
      <div className="conn">
        <span className={status.github.reachable ? "on" : "off"}>GitHub {status.github.reachable ? "reachable" : "unreachable"}</span>
        <span className={status.token ? "on" : "off"}>Token {status.token ? (status.github.authed ? "valid" : "rejected") : "not set"}</span>
        {status.github.remaining !== undefined && <span className={status.github.remaining > 20 ? "on" : "off"}>{status.github.remaining}/{status.github.limit} requests left</span>}
        <span className={status.webhook ? "on" : "off"}>Webhook secret {status.webhook ? "set" : "not set"}</span>
        <span className={status.admin ? "on" : "off"}>Admin token {status.admin ? "set" : "not set"}</span>
        <span className={status.persistent ? "on" : "off"}>Storage {status.persistent ? "persistent" : "temporary"}</span>
      </div>

      {total === 0 ? (
        <div className="panel empty"><h3>Nothing loaded yet</h3><p>Type a repository above and press <b>Sync from GitHub</b>. It reads the latest 20 pull requests and their Zof / Control check. Public repos work without a token; a token raises the limit from 60 to 5,000 requests an hour. Or press <b>Load sample</b> to see 12 pull requests from a real trial.</p></div>
      ) : (
        <>
          <div className="tiles">
            <div className="tile"><div className="n">{na}<small> / {total}</small></div><div className="l">could not be assessed</div></div>
            <div className="tile"><div className="n">{count("authorized")}<small> / {total}</small></div><div className="l">authorized</div></div>
            <div className="tile"><div className="n">{blocks}<small> / {total}</small></div><div className="l">would block the merge</div></div>
            <div className="tile"><div className="n" style={{ fontSize: 20, paddingTop: 5 }}>{cfg.whenNotAssessed === "block" ? "Block" : "Warn"}</div><div className="l">when it cannot assess</div></div>
          </div>

          <div className="panel">
            <h2>Verdicts</h2>
            <div className="stack">
              {(["authorized", "denied", "awaiting_approval", "cannot_assess"] as const).map((v) => <i key={v} style={{ width: `${pct(count(v))}%`, background: COLOR[v] }} />)}
            </div>
            <div className="legend">
              {(["authorized", "denied", "awaiting_approval", "cannot_assess"] as const).map((v) => <span key={v} style={{ ["--c" as string]: COLOR[v] }}>{LABEL[v]} {count(v)}</span>)}
            </div>
          </div>

          {gaps.size > 0 && (
            <div className="panel">
              <h2>What is missing, and who fixes it</h2>
              <div className="gaps">
                {[...gaps.values()].sort((a, b) => b.n - a.n).map((g) => (
                  <div className="gap-row" key={g.code}>
                    <div>
                      <div className="row" style={{ gap: 8 }}><span className={`own ${g.owner}`}>{WHO[g.owner]}</span><span className="mono faint">{g.code}</span></div>
                      <h3 style={{ marginTop: 6 }}>{g.plain}</h3>
                      <div className="next">{g.fix}</div>
                    </div>
                    <div><b>{g.n}</b> <span className="mute">of {total} PRs</span><div className="bar"><i style={{ width: `${pct(g.n)}%` }} /></div></div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="panel">
            <h2>Pull requests</h2>
            <table>
              <thead><tr><th>#</th><th>Title</th><th>Verdict</th><th>Risk</th><th>Merge</th><th>Retry</th></tr></thead>
              <tbody>{items.map((i) => (
                <tr key={i.snapshot.pr}>
                  <td className="n"><a href={`/pr/${i.snapshot.pr}?repo=${encodeURIComponent(repo)}`}>#{i.snapshot.pr}</a></td>
                  <td><a href={`/pr/${i.snapshot.pr}?repo=${encodeURIComponent(repo)}`} style={{ color: "var(--ink)" }}>{i.snapshot.title}</a></td>
                  <td><span className={`chip v-${i.decision.verdict}`}>{LABEL[i.decision.verdict]}</span></td>
                  <td>{i.decision.risk}</td>
                  <td className="mute">{MERGE(i.decision.mergeEffect)}</td>
                  <td className="mute">{i.retry.status === "retrying" ? `attempt ${i.retry.attempt}` : i.retry.status === "gave_up" ? `gave up (${i.retry.attempts})` : "–"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
