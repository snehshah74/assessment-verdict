import { storeFor } from "@/lib/store.ts";
import { DEFAULT_REPO } from "@/lib/env.ts";
import { LABEL, WHO, COLOR, MERGE } from "@/lib/ui.ts";
import { getStatus } from "@/lib/status.ts";
import { PLACEHOLDER_REPO } from "@/lib/repo.ts";
import { getViewer } from "@/lib/viewer.ts";
import { refreshIfStale } from "@/lib/sync.ts";
import { tokenFor } from "@/lib/ghapp.ts";
import PrTable from "./PrTable.tsx";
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
  const blocks = items.filter((i) => i.decision.mergeEffect === "blocks").length;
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

  return (
    <>
      <div className="crumb">{sample ? "Sample data" : v.inst ? v.inst.login : "Repository"}</div>
      <h1 className="mono" style={{ fontSize: 20 }}>{repo || "No repository yet"}</h1>
      <p className="sub">Every pull request gets a verdict. When it could not be assessed, you see who fixes it and what to do.</p>
      {sample && <div className="note">You are looking at sample data from a real trial, kept apart from your repositories. <a href="/">Exit sample</a></div>}
      {sp.error && <div className="note err">{sp.error}</div>}
      {sp.msg && <div className="note ok">{sp.msg}</div>}
      {repos.length > 1 && <div className="repos">{repos.map((r) => <a key={r} href={`/?repo=${encodeURIComponent(r)}${sq}`} className={r === repo ? "on" : ""}>{r}</a>)}</div>}
      {!sample && (
        <form method="post" className="row">
          {v.mode === "single" && <input name="repo" defaultValue={repo === PLACEHOLDER_REPO ? "" : repo} placeholder="owner/name or a GitHub URL" size={36} aria-label="Repository" />}
          {v.mode === "app" && <input name="repo" defaultValue={repo === PLACEHOLDER_REPO ? "" : repo} placeholder="owner/name, to sync one repository" size={32} aria-label="Repository" />}
          <button formAction="/api/sync">{v.mode === "app" ? "Sync this repository" : "Sync from GitHub"}</button>
          {v.mode === "app" && <button className="alt" formAction="/api/sync?all=1" formNoValidate>Sync all repositories</button>}
          <button formAction="/api/replay" className="alt" formNoValidate>Load sample (12 PRs)</button>
          <button formAction="/api/replay" name="set" value="demo" className="alt" formNoValidate>Load demo set (10 PRs)</button>
        </form>
      )}
      <div className="conn">
        <span className={status.github.reachable ? "on" : "off"}>GitHub {status.github.reachable ? "reachable" : "unreachable"}</span>
        {v.mode === "app" ? (
          <>
            <span className={v.signedIn ? "on" : "off"}>{v.signedIn ? `Signed in as ${v.login}` : "Not signed in"}</span>
            <span className={status.webhook ? "on" : "off"}>Live updates {status.webhook ? "on (webhooks)" : "off"}</span>
          </>
        ) : (
          <>
            <span className={status.token ? "on" : "off"}>Token {status.token ? (status.github.authed ? "valid" : "rejected") : "not set"}</span>
            {status.github.remaining !== undefined && <span className={status.github.remaining > 20 ? "on" : "off"}>{status.github.remaining}/{status.github.limit} requests left</span>}
            <span className={status.webhook ? "on" : "off"}>Webhook secret {status.webhook ? "set" : "not set"}</span>
            <span className={status.admin ? "on" : "off"}>Admin token {status.admin ? "set" : "not set"}</span>
          </>
        )}
        <span className={status.persistent ? "on" : "off"}>Storage {status.persistent ? "persistent" : "temporary"}</span>
      </div>

      {total === 0 ? (
        <div className="panel empty"><h3>Nothing loaded yet</h3><p>{v.mode === "app" ? <>Press <b>Sync my repositories</b> to read the latest pull requests of every repository the app is installed on. After that, new pull requests and check results arrive by themselves.</> : <>Type a repository above and press <b>Sync from GitHub</b>. It reads the latest 20 pull requests and their release check.</>} Or press <b>Load sample</b> to see 12 pull requests from a real trial.</p></div>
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
            <PrTable colors={COLOR} labels={LABEL} rows={items.map((i) => ({
              pr: i.snapshot.pr, title: i.snapshot.title, verdict: i.decision.verdict, verdictLabel: LABEL[i.decision.verdict], risk: String(i.decision.risk), merge: MERGE(i.decision.mergeEffect),
              href: `/pr/${i.snapshot.pr}?repo=${encodeURIComponent(repo)}${sq}`,
              next: i.retry.status === "retrying" ? `rechecking (attempt ${i.retry.attempt})` : i.retry.status === "gave_up" ? `Gave up after ${i.retry.attempts} tries. Needs a person.` : (() => { const r = i.decision.reasons[0]; return r ? `${WHO[r.owner]}: ${r.fix.split(". ")[0]}` : "Nothing"; })(),
              reasons: i.decision.reasons.map((r) => ({ code: r.code, owner: r.owner, ownerLabel: WHO[r.owner], plain: r.plain, fix: r.fix })),
            }))} />
          </div>
        </>
      )}
    </>
  );
}
