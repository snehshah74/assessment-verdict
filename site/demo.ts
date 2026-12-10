import { assess, canonical, evidenceRecord, nextRetry, type Check, type CheckState, type Snapshot } from "../lib/engine.ts";
import { trialReplay } from "../lib/replay.ts";

type Cfg = { whenNotAssessed: "block" | "warn"; tier: number | null; enforcementOn: boolean };
const KEY = "av-demo-v1";
let cfg: Cfg = { whenNotAssessed: "block", tier: null, enforcementOn: false };
let audit: { at: string; field: string; from: string; to: string }[] = [];
try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s) { cfg = s.cfg; audit = s.audit; } } catch {}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ cfg, audit })); } catch {} };

const snaps: Snapshot[] = trialReplay("example-org/example-repo");
let sel = 8;
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const LABEL: Record<string, string> = { authorized: "Authorized", denied: "Denied", cannot_assess: "Could not assess", awaiting_approval: "Awaiting approval" };
const WHO: Record<string, string> = { zof: "Zof", repo: "Your repo", org: "Org admin" };

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const withCfg = (s: Snapshot): Snapshot => ({ ...s, tier: s.tier ?? cfg.tier, enforcementOn: s.enforcementOn || cfg.enforcementOn });
const decide = (s: Snapshot) => assess(withCfg(s), { whenNotAssessed: cfg.whenNotAssessed });

function setCfg(next: Partial<Cfg>) {
  for (const f of Object.keys(next) as (keyof Cfg)[]) if (String(cfg[f]) !== String(next[f])) audit.unshift({ at: new Date().toISOString(), field: f, from: String(cfg[f]), to: String(next[f]) });
  cfg = { ...cfg, ...next }; persist(); render();
}

async function render() {
  const rows = snaps.map((s) => ({ s, d: decide(s) }));
  const na = rows.filter((r) => r.d.verdict === "cannot_assess").length;
  const gaps = new Map<string, { plain: string; code: string; owner: string; fix: string; n: number }>();
  for (const { d } of rows) for (const r of d.reasons) if (r.kind === "not_assessed") { const g = gaps.get(r.code) ?? { ...r, n: 0 }; g.n++; gaps.set(r.code, g); }
  $("summary").innerHTML = `<p class="big">${na} of ${rows.length} pull requests could not be assessed (${Math.round((na / rows.length) * 100)}%)</p>
    <table><thead><tr><th>What is missing</th><th>Who fixes it</th><th>Next step</th><th>PRs</th></tr></thead><tbody>${[...gaps.values()].sort((a, b) => b.n - a.n).map((g) =>
      `<tr><td>${esc(g.plain)}<div class="mono mute">${g.code}</div></td><td>${WHO[g.owner]}</td><td>${esc(g.fix)}</td><td>${g.n} of ${rows.length}</td></tr>`).join("")}</tbody></table>`;
  $("list").innerHTML = rows.map(({ s, d }) => `<tr class="${s.pr === sel ? "sel" : ""}" data-pr="${s.pr}"><td>#${s.pr}</td><td>${esc(s.title)}</td>
    <td><span class="pill p-${d.verdict}">${LABEL[d.verdict]}</span></td><td>${d.risk}</td><td>${d.mergeEffect === "blocks" ? "Blocks merge" : d.mergeEffect === "warns" ? "Warns only" : "Does not stop merge"}</td></tr>`).join("");
  ($("mode") as HTMLSelectElement).value = cfg.whenNotAssessed;
  ($("tier") as HTMLSelectElement).value = cfg.tier === null ? "" : String(cfg.tier);
  ($("enf") as HTMLInputElement).checked = cfg.enforcementOn;
  $("audit").innerHTML = audit.length ? audit.map((a) => `<tr><td class="mono">${a.at}</td><td>${a.field}</td><td>${a.from}</td><td>${a.to}</td></tr>`).join("") : `<tr><td class="mute" colspan="4">No changes yet.</td></tr>`;
  await renderDetail();
}

async function renderDetail() {
  const s = snaps.find((x) => x.pr === sel)!;
  const eff = withCfg(s);
  const d = decide(s);
  const policy = { whenNotAssessed: cfg.whenNotAssessed };
  const rec = evidenceRecord(eff, d, policy);
  const hash = await sha256(canonical(rec));
  const retry = nextRetry(d, 0, Date.now());
  $("detail").innerHTML = `
    <p class="mono mute">${s.repo} · PR #${s.pr}</p><h2 style="font-size:20px;margin:0 0 6px">${esc(s.title)}</h2>
    <p class="big"><span class="pill p-${d.verdict}">${LABEL[d.verdict]}</span> &nbsp;${d.title}</p><p>${esc(d.summary)}</p>
    <div class="kv"><b>Assessment</b><span>${d.assessment.replace("_", " ")}</span><b>Risk</b><span>${d.risk}${d.risk === "Not rated" ? " (service tier not set)" : ""}</span>
    <b>GitHub check</b><span>conclusion “${d.conclusion}” · ${d.mergeEffect === "blocks" ? "stops the merge" : d.mergeEffect === "warns" ? "warns, merge allowed" : "does not stop the merge"}</span>
    <b>Retry</b><span>${retry.status === "retrying" ? `Zof-side: would retry in ${Math.round((retry.nextAt - Date.now()) / 1000)} s (attempt 1 of 5)` : "Not needed"}</span></div>
    <h3>Why, and who fixes it</h3>${d.reasons.length ? `<table><tbody>${d.reasons.map((r) => `<tr><td>${esc(r.plain)}<div class="mono mute">${r.code}</div></td><td>${WHO[r.owner]}</td><td>${esc(r.fix)}</td></tr>`).join("")}</tbody></table>` : `<p class="mute">No reasons: every required check passed.</p>`}
    <h3>Try it: change what happened to each check</h3>
    ${s.checks.map((c: Check, i: number) => `<div class="row"><span style="min-width:120px">${esc(c.name)}</span><select data-chk="${i}">${(["passed", "failed", "could_not_run", "not_run"] as CheckState[]).map((st) => `<option value="${st}" ${c.state === st ? "selected" : ""}>${st.replace(/_/g, " ")}</option>`).join("")}</select></div>`).join("")}
    <div class="row"><span style="min-width:120px">Approvals</span><label><input type="checkbox" id="own" ${s.approvals.ownerKnown ? "checked" : ""}/> owner mapped</label><label><input type="checkbox" id="appr" ${s.approvals.satisfied ? "checked" : ""}/> approved</label></div>
    <p class="mute">Try: set Unit tests to passed, tier to 2, tick owner mapped and approved. Only then does it become Authorized.</p>
    <h3>Evidence record</h3><p class="mute">Hash <span class="mono">${hash.slice(0, 16)}…</span> covers decision, reasons and the policy in force. Export time is not hashed.</p>
    <p><button class="alt" id="dl">Download JSON</button></p><pre>${esc(JSON.stringify(rec, null, 2))}</pre>`;
  document.querySelectorAll<HTMLSelectElement>("[data-chk]").forEach((el) => el.onchange = () => { s.checks[Number(el.dataset.chk)] = { ...s.checks[Number(el.dataset.chk)], state: el.value as CheckState, reason: el.value === "passed" ? undefined : s.checks[Number(el.dataset.chk)].reason ?? (el.value === "failed" ? "blocking_check_failed" : el.value === "not_run" ? "missing_blocking_evidence" : "capability_unavailable") }; render(); });
  ($("own") as HTMLInputElement).onchange = (e) => { s.approvals.ownerKnown = (e.target as HTMLInputElement).checked; render(); };
  ($("appr") as HTMLInputElement).onchange = (e) => { s.approvals.satisfied = (e.target as HTMLInputElement).checked; render(); };
  $("dl").onclick = () => { const b = new Blob([JSON.stringify({ record: rec, hash, exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `evidence-pr-${s.pr}.json`; a.click(); };
}

document.addEventListener("click", (e) => { const tr = (e.target as HTMLElement).closest("tr[data-pr]") as HTMLElement | null; if (tr) { sel = Number(tr.dataset.pr); render(); } });
$("mode").onchange = (e) => setCfg({ whenNotAssessed: (e.target as HTMLSelectElement).value as Cfg["whenNotAssessed"] });
$("tier").onchange = (e) => { const v = (e.target as HTMLSelectElement).value; setCfg({ tier: v === "" ? null : Number(v) }); };
$("enf").onchange = (e) => setCfg({ enforcementOn: (e.target as HTMLInputElement).checked });
$("reset").onclick = () => { localStorage.removeItem(KEY); location.reload(); };
render();
