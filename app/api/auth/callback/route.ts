import { appConfigured, forgetInstallations, userInstallations, webBase } from "@/lib/ghapp.ts";
import { COOKIE, cookieOpts, seal, unseal, type Session } from "@/lib/session.ts";
import { go, publicOrigin } from "@/lib/http.ts";
export const dynamic = "force-dynamic";

const api = () => process.env.GITHUB_API || "https://api.github.com";
const cookieOf = (req: Request, name: string) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1);

export async function GET(req: Request) {
  if (!appConfigured()) return go(req, "/");
  const q = new URL(req.url).searchParams;
  const code = q.get("code");
  const state = q.get("state");
  // GitHub's "install finished" redirect carries a code but no state of ours, because we did not start it.
  // Never exchange that code. If the person is already signed in, just show them the refreshed list;
  // otherwise start a normal sign-in.
  if (q.get("installation_id") && (!code || !state || state !== cookieOf(req, COOKIE.state))) {
    const sess = unseal<Session>(decodeURIComponent(cookieOf(req, COOKIE.session) ?? ""));
    if (sess) { forgetInstallations(sess.token); return go(req, "/?msg=" + encodeURIComponent("App installed. Press Sync my repositories.")); }
    return go(req, "/api/auth/login");
  }
  // GitHub names itself in `iss` (RFC 9207). If it is present and is anyone else, this callback was not sent by GitHub.
  const iss = q.get("iss");
  if (iss && iss !== `${webBase()}/login/oauth`) return go(req, "/?error=" + encodeURIComponent("Sign-in came from an unexpected source and was refused."));
  if (!code) return go(req, "/");
  if (!state || state !== cookieOf(req, COOKIE.state)) return go(req, "/?error=" + encodeURIComponent("Sign-in expired or was not started here. Try again."));
  const tok = await fetch(`${webBase()}/login/oauth/access_token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: process.env.GH_APP_CLIENT_ID, client_secret: process.env.GH_APP_CLIENT_SECRET, code, redirect_uri: `${publicOrigin(req)}/api/auth/callback` }),
    signal: AbortSignal.timeout(15000),
  }).then((r) => r.json() as Promise<{ access_token?: string; error_description?: string }>).catch(() => ({} as { access_token?: string; error_description?: string }));
  if (!tok.access_token) return go(req, "/?error=" + encodeURIComponent(tok.error_description || "GitHub did not complete the sign-in."));
  const me = await fetch(`${api()}/user`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) }).then((r) => r.json() as Promise<{ id?: number; login?: string }>).catch(() => ({} as { id?: number; login?: string }));
  if (!me.id || !me.login) return go(req, "/?error=" + encodeURIComponent("Could not read your GitHub profile."));
  const installs = (await userInstallations(tok.access_token).catch(() => [])) ?? [];
  const res = go(req, installs.length ? "/?msg=" + encodeURIComponent(`Signed in as ${me.login}.`) : "/");
  res.cookies.set(COOKIE.session, seal({ id: me.id, login: me.login, token: tok.access_token }), cookieOpts(req, 7 * 24 * 3600));
  res.cookies.delete(COOKIE.state);
  return res;
}
