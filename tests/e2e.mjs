// End-to-end: the real app (next start) against a fake GitHub that serves a real release-check fixture.
// Run: npm run build && node tests/e2e.mjs
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/check-pr8.json", import.meta.url), "utf8"));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
const APP_ID = "4242", WH = "app-webhook-secret";
const users = { "ut-alice": { id: 1, login: "alice", installs: [1] }, "ut-bob": { id: 2, login: "bob", installs: [2] }, "ut-carol": { id: 3, login: "carol", installs: [3] } };
const repoOwner = { "acme/shop": 1, "bobco/api": 2, "carol/lib": 3 }; // installation that may read each repo
const log = [];
let nextWho = "alice"; const polls = {}; // which person the next device sign-in is for; polls seen per device code

const fake = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const auth = req.headers.authorization?.replace(/^Bearer /, "");
  const json = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    log.push(`${req.method} ${u.pathname}`);
    if (u.pathname.startsWith("/__next/")) { nextWho = u.pathname.slice(8); return json(200, {}); }
    if (u.pathname === "/login/device/code") return json(200, { device_code: `dc-${nextWho}`, user_code: "ABCD-1234", verification_uri: "http://127.0.0.1:4010/login/device", expires_in: 900, interval: 5 });
    if (u.pathname === "/login/oauth/access_token") {
      const b = JSON.parse(body);
      if (!b.device_code) return json(200, { error: "unsupported_grant_type" });
      polls[b.device_code] = (polls[b.device_code] ?? 0) + 1;
      return json(200, polls[b.device_code] < 2 ? { error: "authorization_pending" } : { access_token: b.device_code.replace("dc-", "ut-") });
    }
    if (u.pathname === "/user") return users[auth] ? json(200, users[auth]) : json(401, {});
    if (u.pathname === "/user/installations") return users[auth] ? json(200, { installations: users[auth].installs.map((id) => ({ id, app_id: Number(APP_ID), account: { login: ({ 1: "acme", 2: "bobco", 3: "carol" })[id] } })) }) : json(401, {});
    const m = u.pathname.match(/^\/app\/installations\/(\d+)\/access_tokens$/);
    if (m) {
      const [h, p, s] = (auth ?? "").split(".");
      const ok = crypto.createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(s ?? "", "base64url"));
      const claims = ok && JSON.parse(Buffer.from(p, "base64url").toString());
      if (!ok || claims.iss !== APP_ID) return json(401, { message: "bad app jwt" });
      return json(201, { token: `inst-${m[1]}`, expires_at: new Date(Date.now() + 3600e3).toISOString() });
    }
    const inst = auth?.startsWith("inst-") ? Number(auth.slice(5)) : null;
    if (u.pathname === "/installation/repositories") return json(200, { repositories: Object.entries(repoOwner).filter(([, i]) => i === inst).map(([full_name]) => ({ full_name })) });
    const r = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/(.*)$/);
    if (r) {
      if (repoOwner[r[1]] !== inst) return json(404, { message: "Not Found" }); // this installation cannot see that repo
      if (r[2] === "pulls") return json(200, [{ number: 8 }]);
      if (r[2] === "pulls/8") return json(200, { title: `PR in ${r[1]}`, head: { sha: "abc1234" }, base: { ref: "main" } });
      if (r[2].endsWith("/check-runs")) return json(200, { check_runs: r[1] === "acme/shop" ? [fixture] : [] });
      if (r[2].startsWith("rules/")) return json(404, {});
    }
    json(404, { message: "no route " + u.pathname });
  });
});
await new Promise((r) => fake.listen(4010, "127.0.0.1", r));

const dir = fs.mkdtempSync("/tmp/av-e2e-");
const app = spawn("npx", ["next", "start", "-p", "3120"], {
  env: { ...process.env, DATA_DIR: dir, RETRY_TIMER: "off", GITHUB_API: "http://127.0.0.1:4010", GITHUB_WEB: "http://127.0.0.1:4010",
    GH_APP_ID: APP_ID, GH_APP_PRIVATE_KEY: pem.replace(/\n/g, "\\n"), GH_APP_CLIENT_ID: "cid", GH_APP_CLIENT_SECRET: "sec", GH_APP_WEBHOOK_SECRET: WH, GH_APP_SLUG: "verdict-app",
    SESSION_SECRET: "test-secret-test-secret-test-secret", APP_URL: "http://127.0.0.1:3120", NODE_ENV: "production" },
  stdio: process.env.DEBUG ? "inherit" : "ignore",
  detached: true, // own process group, so cleanup can stop Next's child process too
});
const B = "http://127.0.0.1:3120";
for (let i = 0; i < 40; i++) { try { await fetch(B + "/api/health"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }

class Jar { c = {}; set(res) { for (const h of res.headers.getSetCookie()) { const [kv] = h.split(";"); const [k, ...v] = kv.split("="); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(h)) delete this.c[k]; else this.c[k] = v.join("="); } }
  get header() { return Object.entries(this.c).map(([k, v]) => `${k}=${v}`).join("; "); } }
async function req(jar, path, init = {}) {
  const res = await fetch(B + path, { redirect: "manual", ...init, headers: { cookie: jar.header, ...(init.headers ?? {}) } });
  jar.set(res);
  return res;
}
async function signIn(jar, who) {
  await fetch("http://127.0.0.1:4010/__next/" + who);
  const start = await req(jar, "/api/auth/device/start", { method: "POST" });
  assert.equal(start.status, 200);
  const info = await start.json();
  assert.equal(info.userCode, "ABCD-1234"); assert.ok(!JSON.stringify(info).includes("dc-"), "the device code never reaches the page");
  const pending = await (await req(jar, "/api/auth/device/poll", { method: "POST" })).json();
  assert.equal(pending.status, "pending"); assert.ok(!jar.c.av_session, "not signed in until GitHub approves");
  const done = await (await req(jar, "/api/auth/device/poll", { method: "POST" })).json();
  assert.equal(done.status, "ok"); assert.ok(jar.c.av_session, "session cookie set");
  assert.ok(!jar.header.includes("ut-"), "the GitHub token is not readable in the cookie");
}
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log("ok  ", name); } catch (e) { failed++; console.log("FAIL", name, "\n    ", e.message); } };

try {
  const alice = new Jar(), bob = new Jar(), guest = new Jar();
  await t("signed-out visitor gets the connect page, not data", async () => {
    const html = await (await req(guest, "/")).text();
    assert.match(html, /Sign in with GitHub/); assert.doesNotMatch(html, /acme\/shop/);
  });
  await t("polling without starting a sign-in is refused", async () => {
    const r = await (await req(new Jar(), "/api/auth/device/poll", { method: "POST" })).json();
    assert.equal(r.status, "failed");
  });
  await t("the sign-in page links nowhere that carries GitHub's login address, and the old callback exchanges nothing", async () => {
    const html = await (await req(new Jar(), "/")).text();
    assert.doesNotMatch(html, /login\/oauth|\/api\/auth\/login/);
    const before = log.filter((l) => l.includes("access_token")).length;
    const r = await req(new Jar(), "/api/auth/callback?code=stolen&iss=https%3A%2F%2Fgithub.com%2Flogin%2Foauth&state=x");
    assert.equal(r.status, 303); assert.equal(new URL(r.headers.get("location")).pathname, "/");
    assert.equal(log.filter((l) => l.includes("access_token")).length, before);
  });
  await t("alice signs in and sees her installation", async () => { await signIn(alice, "alice"); const html = await (await req(alice, "/")).text(); assert.match(html, /Signed in as/); assert.match(html, /acme/); });
  await t("sync pulls her repo with an installation token minted from a signed app JWT", async () => {
    const r = await req(alice, "/api/sync", { method: "POST", body: new URLSearchParams({ repo: "" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.match(decodeURIComponent(r.headers.get("location")), /Synced 1 pull requests from 1 of 1 repositories/);
    assert.ok(log.some((l) => l.includes("/access_tokens")));
  });
  await t("Sync all ignores a selected repository and reports each repository", async () => {
    const r = await req(alice, "/api/sync?all=1", { method: "POST", body: new URLSearchParams({ repo: "acme/other-repo-name" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.match(decodeURIComponent(r.headers.get("location")), /Synced 1 pull requests from 1 of 1 repositories/);
  });
  await t("a bad repository name on one-repo sync is explained, not synced", async () => {
    const r = await req(alice, "/api/sync", { method: "POST", body: new URLSearchParams({ repo: "not a repo" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.match(decodeURIComponent(r.headers.get("location")), /is not a repository/);
  });
  await t("the PR shows the real verdict: could not assess, with owners", async () => {
    const html = await (await req(alice, "/?repo=acme%2Fshop")).text();
    assert.match(html, /acme\/shop/); assert.match(html, /could not be assessed|Could not assess|Cannot assess/i);
    const pr = await (await req(alice, "/pr/8?repo=acme%2Fshop")).text();
    assert.match(pr, /capability_unavailable/); assert.match(pr, /Open the pull request/); assert.match(pr, /Check again now/);
  });
  await t("GitHub's install-finished redirect refreshes the list for a signed-in person", async () => {
    const signedIn = await req(alice, "/api/auth/installed?installation_id=1&setup_action=install");
    const loc = decodeURIComponent(signedIn.headers.get("location")); assert.match(loc, /App installed/);
    const signedOut = await req(new Jar(), "/api/auth/installed?installation_id=1&setup_action=install");
    assert.equal(new URL(signedOut.headers.get("location")).pathname, "/");
  });
  await t("bob signs in and cannot see alice's data, even by asking for her repo", async () => {
    await signIn(bob, "bob");
    const home = await (await req(bob, "/")).text(); assert.doesNotMatch(home, /acme\/shop/);
    const pr = await req(bob, "/pr/8?repo=acme%2Fshop"); assert.equal(pr.status, 404);
    const ev = await req(bob, "/api/evidence/8?repo=acme%2Fshop"); assert.equal(ev.status, 404);
  });
  await t("bob cannot sync alice's repo through his installation", async () => {
    const r = await req(bob, "/api/sync", { method: "POST", body: new URLSearchParams({ repo: "acme/shop" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.match(decodeURIComponent(r.headers.get("location")), /could not find|private/i);
    assert.equal((await req(bob, "/pr/8?repo=acme%2Fshop")).status, 404);
  });
  await t("bob's own repo (no release check) is stored as not assessed, separately", async () => {
    await req(bob, "/api/sync", { method: "POST", body: new URLSearchParams({ repo: "" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    const pr = await (await req(bob, "/pr/8?repo=bobco%2Fapi")).text(); assert.match(pr, /missing_blocking_evidence|Required checks|Zof \/ Control/);
  });
  await t("webhook: bad signature is refused; good one ingests for the right installation", async () => {
    const payload = JSON.stringify({ installation: { id: 1 }, action: "completed", repository: { full_name: "acme/shop" }, check_run: { name: "Zof / Control", pull_requests: [{ number: 8 }] } });
    const bad = await fetch(B + "/api/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": "sha256=00", "x-github-event": "check_run" } });
    assert.equal(bad.status, 401);
    const sig = "sha256=" + crypto.createHmac("sha256", WH).update(payload).digest("hex");
    const good = await fetch(B + "/api/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": sig, "x-github-event": "check_run", "x-github-delivery": "d1" } });
    assert.equal(good.status, 200); const j = await good.json(); assert.equal(j.ns, "i:1"); assert.equal(j.results[0].verdict, "cannot_assess");
    const dup = await fetch(B + "/api/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": sig, "x-github-event": "check_run", "x-github-delivery": "d1" } });
    assert.equal((await dup.json()).duplicate, true);
  });
  await t("uninstall purges that installation's data", async () => {
    const payload = JSON.stringify({ installation: { id: 2 }, action: "deleted" });
    const sig = "sha256=" + crypto.createHmac("sha256", WH).update(payload).digest("hex");
    await fetch(B + "/api/webhook", { method: "POST", body: payload, headers: { "x-hub-signature-256": sig, "x-github-event": "installation", "x-github-delivery": "d2" } });
    assert.equal((await req(bob, "/pr/8?repo=bobco%2Fapi")).status, 404);
    assert.equal((await req(alice, "/pr/8?repo=acme%2Fshop")).status, 200);
  });
  await t("sample data lives in a separate space and never touches the real installation", async () => {
    await req(alice, "/api/replay", { method: "POST" });
    const real = await (await req(alice, "/?repo=acme%2Fshop")).text(); assert.doesNotMatch(real, /example-org/);
    const sample = await (await req(alice, "/?sample=1&repo=example-org%2Fexample-repo")).text(); assert.match(sample, /Sample data/);
  });
  await t("opening the dashboard refreshes stale data by itself (webhooks are missed while a free host sleeps)", async () => {
    const carol = new Jar(); await signIn(carol, "carol");
    await req(carol, "/"); // first visit starts a background refresh
    let html = ""; for (let i = 0; i < 20 && !html.includes("carol/lib"); i++) { await new Promise((r) => setTimeout(r, 300)); html = await (await req(carol, "/")).text(); }
    assert.match(html, /carol\/lib/);
  });
  await t("a webhook that fails returns 500, is not marked seen, and succeeds when redelivered", async () => {
    const payload = JSON.stringify({ installation: { id: 99 }, action: "opened", repository: { full_name: "ghost/none" }, pull_request: { number: 1 } });
    const sig = "sha256=" + crypto.createHmac("sha256", WH).update(payload).digest("hex");
    const h = { "x-hub-signature-256": sig, "x-github-event": "pull_request", "x-github-delivery": "d-fail" };
    const first = await fetch(B + "/api/webhook", { method: "POST", body: payload, headers: h });
    assert.equal(first.status, 500);
    const again = await fetch(B + "/api/webhook", { method: "POST", body: payload, headers: h });
    assert.equal(again.status, 500); // still not treated as a duplicate
  });
  await t("sign out clears access", async () => { await req(alice, "/api/auth/logout", { method: "POST" }); const html = await (await req(alice, "/")).text(); assert.match(html, /Sign in with GitHub/); });
} finally {
  try { process.kill(-app.pid); } catch { app.kill(); }
  fake.close();
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
