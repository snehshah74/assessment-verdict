import { storeFor } from "@/lib/store.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
import { LABEL, WHO, COLOR, MERGE } from "@/lib/ui.ts";
import { getStatus } from "@/lib/status.ts";
import { PLACEHOLDER_REPO } from "@/lib/repo.ts";
import { getViewer } from "@/lib/viewer.ts";
import { refreshIfStale } from "@/lib/sync.ts";
import { tokenFor } from "@/lib/ghapp.ts";
import PrTable from "./PrTable.tsx";
import RepoSwitch from "./RepoSwitch.tsx";
export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ repo?: string; error?: string; msg?: string; sample?: string }> }) {
  const sp = await searchParams;
  const sample = sp.sample === "1";
  const v = await getViewer({ sample });
  if (v.canSync && !sample) refreshIfStale(v.ns, () => tokenFor(v.ns));
  const store = storeFor(v.ns);
  const repos = await store.repos();
  const repo = sp.repo || (v.mode === "single" ? DEFAULT_REPO : repos[0] || "");
  const items = repo ? await store.list(repo) : [];
  const total = items.length;
  const count = (x: string) => items.filter((i) => i.decision.verdict === x).length;
  const na = count("cannot_assess");
  const gaps = new Map<string, { code: string; owner: string; fix: string; plain: string; n: number }>();
  for (const i of items) for (const r of i.decision.reasons) if (r.kind === "not_assessed") { const g = gaps.get(r.code) ?? { ...r, n: 0 }; g.n++; gaps.set(r.code, g); }
  const cfg = await store.getConfig(repo || PLACEHOLDER_REPO);
  const status = await getStatus();
  const sq = sample ? "&sample=1" : "";
  const slug = process.env.GH_APP_SLUG;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);

  if (v.mode === "app" && !sample && !v.signedIn) {
    return (
      <>
        <div className="crumb">Assessment verdict</div>
        <h1>See why a pull request could not be assessed, and who fixes it</h1>
        {sp.error && <div className="note err">{sp.error}</div>}
        <div className="hero2">
          <h2>Connect your repositories</h2>
          <ol>
            <li>Sign in with GitHub.</li>
            <li>Install the app on the repositories that run your release checks. It only reads pull requests and checks.</li>
            <li>Your pull requests appear here by themselves, each with a verdict and the next step.</li>
          </ol>
          <p className="mute" style={{ fontSize: 13 }}>Assessment Verdict is an independent tool. It is not made by GitHub or by any release-check vendor. You sign in on github.com, we never see your GitHub password, and the app only gets read access to pull requests and checks.</p>
          <div className="row"><a className="btn" href="/api/auth/login">Sign in with GitHub</a>
            <form method="post" action="/api/replay" style={{ display: "inline" }}><button className="alt">Look at sample data</button></form></div>
        </div>
      </>
    );
  }
  if (v.mode === "app" && !sample && v.needsInstall) {
    return (
      <>
        <div className="crumb">Assessment verdict</div>
        <h1>One more step: install the app</h1>
        {sp.error && <div className="note err">{sp.error}</div>}
        <div className="hero2">
          <h2>Signed in as {v.login}</h2>
          <p className="mute">The app is not installed on any account you can access. Install it on the repositories that run your release checks. It asks for read-only access to pull requests and checks.</p>
          {slug ? <a className="btn" href={`https://github.com/apps/${slug}/installations/new`}>Install on GitHub</a> : <p className="note err">The server has no GH_APP_SLUG set.</p>}
          <p className="mute" style={{ marginTop: 14 }}>After installing, come back to this page and refresh.</p>
        </div>
      </>
    );
  }

  const order = (["authorized", "denied", "awaiting_approval", "cannot_assess"] as const);
  let acc = 0;
  const donut = total ? `conic-gradient(${order.map((x) => { const from = acc; acc += pct(count(x)); return `${COLOR[x]} ${from}% ${acc}%`; }).join(", ")})` : "var(--line)";
  const ranked = [...gaps.values()].sort((a, b) => b.n - a.n);
  const top = ranked[0];
  const rest = ranked.slice(1);
  const problems: string[] = [];
  if (!status.github.reachable) problems.push("GitHub is unreachable right now");
  if (v.mode === "app" && !status.webhook) problems.push("Live updates are off");
  if (!status.persistent) problems.push("Data is temporary: it is erased when the server restarts");

  return (
    <>
      <div className="head">
        <RepoSwitch repos={repos.length ? repos : repo ? [repo] : []} current={repo} sq={sq} />
        {!sample && (
          <form method="post" className="actions">
            <button formAction={v.mode === "app" ? "/api/sync?all=1" : "/api/sync"} formNoValidate>{v.mode === "app" ? "Sync all repositories" : "Sync from GitHub"}</button>
            <details className="more">
              <summary>More</summary>
              <div className="menu">
                <input name="repo" defaultValue={repo === PLACEHOLDER_REPO ? "" : repo} placeholder="owner/name or a GitHub URL" aria-label="Repository" />
                <button className="alt" formAction="/api/sync">Sync only this one</button>
                <button className="alt" formAction="/api/replay" formNoValidate>Load sample (12 PRs)</button>
                <button className="alt" formAction="/api/replay" name="set" value="demo" formNoValidate>Load demo set (10 PRs)</button>
              </div>
            </details>
          </form>
        )}
      </div>
      {sample && <div className="note">Sample data from a real trial, kept apart from your repositories. <a href="/">Exit sample</a></div>}
      {sp.error && <div className="note err">{sp.error}</div>}
      {sp.msg && <div className="note ok">{sp.msg}</div>}
      {problems.length > 0 && <div className="note warn">{problems.join(". ")}.</div>}

      {total === 0 ? (
        <div className="panel empty"><h3>Nothing loaded yet</h3>{v.inst && <p className="faint">Account: {v.inst.login}</p>}<p>{v.mode === "app" ? <>Press <b>Sync all repositories</b> to read your latest pull requests. After that, new ones arrive by themselves.</> : <>Type a repository under <b>More</b> and sync it.</>} Or open <b>More</b> to load sample data.</p></div>
      ) : (
        <>
          <section className="hero3">
            <div className="donut" style={{ background: donut }} role="img" aria-label={`${na} of ${total} could not be assessed`}>
              <div><b>{na || count("authorized")}</b><span>of {total}</span></div>
            </div>
            <div className="hero3-text">
              <div className="eyebrow">{cfg.whenNotAssessed === "block" ? "Blocks the merge when it cannot assess" : "Warns when it cannot assess"}</div>
              <h1>{na ? `${na} of ${total} pull requests could not be assessed` : `${count("authorized")} of ${total} pull requests authorized`}</h1>
              <p>{na ? "That is not a finding that they are risky. Something needed to assess them is missing." : "Everything that could be assessed has a verdict."}</p>
              <div className="legend">
                {(["authorized", "denied", "awaiting_approval", "cannot_assess"] as const).filter((x) => count(x) > 0).map((x) => <span key={x} style={{ ["--c" as string]: COLOR[x] }}>{LABEL[x]} {count(x)}</span>)}
              </div>
            </div>
          </section>

          {top && (
            <section className="fixfirst">
              <div className="ff-tag">Fix this first</div>
              <div className="ff-body">
                <div className="row" style={{ gap: 8 }}><span className={`own ${top.owner}`}>{WHO[top.owner]}</span><span className="mono faint">{top.code}</span><span className="mute">· affects {top.n} of {total}</span></div>
                <h3>{top.plain}</h3>
                <p>{top.fix}</p>
              </div>
            </section>
          )}
          {rest.length > 0 && (
            <div className="alsolist">
              <h2>Also missing</h2>
              {rest.map((g) => (
                <div className="also" key={g.code}><span className={`own ${g.owner}`}>{WHO[g.owner]}</span><span><b>{g.plain}</b> <span className="mute">{g.fix}</span></span><span className="mute">{g.n} of {total}</span></div>
              ))}
            </div>
          )}

          <div className="listwrap">
            <PrTable colors={COLOR} labels={LABEL} rows={items.map((i) => ({
              pr: i.snapshot.pr, title: i.snapshot.title, verdict: i.decision.verdict, verdictLabel: LABEL[i.decision.verdict], risk: String(i.decision.risk), merge: MERGE(i.decision.mergeEffect),
              href: `/pr/${i.snapshot.pr}?repo=${encodeURIComponent(repo)}${sq}`,
              next: i.retry.status === "retrying" ? `Rechecking (attempt ${i.retry.attempt})` : i.retry.status === "gave_up" ? `Gave up after ${i.retry.attempts} tries` : (() => { const r = i.decision.reasons[0]; return r ? `${WHO[r.owner]}: ${r.code}` : "Nothing"; })(),
              reasons: i.decision.reasons.map((r) => ({ code: r.code, owner: r.owner, ownerLabel: WHO[r.owner], plain: r.plain, fix: r.fix })),
            }))} />
          </div>
        </>
      )}
    </>
  );
}
