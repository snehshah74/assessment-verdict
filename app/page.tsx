import { store } from "@/lib/store.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
export const dynamic = "force-dynamic";
const LABEL: Record<string, string> = { authorized: "Authorized", denied: "Denied", cannot_assess: "Could not assess", awaiting_approval: "Awaiting approval" };

export default async function Home({ searchParams }: { searchParams: Promise<{ repo?: string; error?: string }> }) {
  const sp = await searchParams;
  const repo = sp.repo || DEFAULT_REPO;
  const items = store.list(repo);
  const total = items.length;
  const count = (v: string) => items.filter((i) => i.decision.verdict === v).length;
  const gaps = new Map<string, { code: string; owner: string; fix: string; plain: string; n: number }>();
  for (const i of items) for (const r of i.decision.reasons) if (r.kind === "not_assessed") { const g = gaps.get(r.code) ?? { ...r, n: 0 }; g.n++; gaps.set(r.code, g); }
  const na = count("cannot_assess");
  const cfg = store.getConfig(repo);

  return (
    <>
      <h1>{repo}</h1>
      <p className="mute">Every pull request gets a verdict and, when Zof could not assess it, who fixes that.</p>
      {sp.error && <p className="err">{sp.error}</p>}
      <div className="row">
        <form action="/api/sync" method="post" className="row"><input name="repo" defaultValue={repo} size={30} /><button>Sync from GitHub</button></form>
        <form action="/api/replay" method="post"><button className="alt">Load sample (12 PRs)</button></form>
      </div>

      {total === 0 ? (
        <div className="card"><h2>Nothing loaded yet</h2><p className="mute">Sync reads the repo's pull requests and their Zof / Control check from GitHub. Load sample replays 12 pull requests recorded from a real trial.</p></div>
      ) : (
        <>
          <div className="card">
            <h2>Setup status</h2>
            <p className="big">{na} of {total} pull requests could not be assessed{total ? ` (${Math.round((na / total) * 100)}%)` : ""}</p>
            <div className="bar" style={{ margin: "10px 0" }}>
              <i style={{ width: `${(count("authorized") / total) * 100}%`, background: "var(--ok)" }} />
              <i style={{ width: `${(count("denied") / total) * 100}%`, background: "var(--bad)" }} />
              <i style={{ width: `${(count("awaiting_approval") / total) * 100}%`, background: "var(--warn)" }} />
              <i style={{ width: `${(na / total) * 100}%`, background: "#8b95a5" }} />
            </div>
            <p className="mute">Authorized {count("authorized")} · Denied {count("denied")} · Awaiting approval {count("awaiting_approval")} · Could not assess {na}. When not assessed: <b>{cfg.whenNotAssessed}</b>.</p>
            {gaps.size > 0 && (
              <table>
                <thead><tr><th>What is missing</th><th>Who fixes it</th><th>Next step</th><th>PRs</th></tr></thead>
                <tbody>{[...gaps.values()].sort((a, b) => b.n - a.n).map((g) => (
                  <tr key={g.code}><td>{g.plain}<div className="mono mute">{g.code}</div></td><td>{g.owner === "zof" ? "Zof" : g.owner === "org" ? "Org admin" : "Your repo"}</td><td>{g.fix}</td><td>{g.n} of {total}</td></tr>
                ))}</tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h2>Pull requests</h2>
            <table>
              <thead><tr><th>#</th><th>Title</th><th>Verdict</th><th>Risk</th><th>Merge effect</th><th>Retry</th></tr></thead>
              <tbody>{items.map((i) => (
                <tr key={i.snapshot.pr}>
                  <td><a href={`/pr/${i.snapshot.pr}?repo=${encodeURIComponent(repo)}`}>#{i.snapshot.pr}</a></td>
                  <td>{i.snapshot.title}</td>
                  <td><span className={`pill p-${i.decision.verdict}`}>{LABEL[i.decision.verdict]}</span></td>
                  <td>{i.decision.risk}</td>
                  <td>{i.decision.mergeEffect === "blocks" ? "Blocks merge" : i.decision.mergeEffect === "warns" ? "Warns only" : "Does not stop merge"}</td>
                  <td className="mute">{i.retry.status === "retrying" ? `attempt ${i.retry.attempt}` : i.retry.status === "gave_up" ? `gave up after ${i.retry.attempts}` : "–"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
