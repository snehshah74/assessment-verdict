import { NextResponse } from "next/server";
import { appConfigured, userInstallations, webBase } from "@/lib/ghapp.ts";
import { COOKIE, cookieOpts, seal } from "@/lib/session.ts";
import { go, publicOrigin } from "@/lib/http.ts";
export const dynamic = "force-dynamic";

const api = () => process.env.GITHUB_API || "https://api.github.com";
const cookieOf = (req: Request, name: string) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1);

export async function GET(req: Request) {
  if (!appConfigured()) return go(req, "/");
  const q = new URL(req.url).searchParams;
  const code = q.get("code");
  // A callback without a code is GitHub's "install finished" redirect with no sign-in step: send them to sign in.
  if (!code) return go(req, q.get("installation_id") ? "/api/auth/login" : "/");
  if (!q.get("state") || q.get("state") !== cookieOf(req, COOKIE.state)) return go(req, "/?error=" + encodeURIComponent("Sign-in expired or was not started here. Try again."));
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
