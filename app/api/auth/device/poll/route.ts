import { NextResponse } from "next/server";
import { appConfigured, userInstallations, webBase } from "@/lib/ghapp.ts";
import { COOKIE, cookieOf, cookieOpts, seal, unseal } from "@/lib/session.ts";
export const dynamic = "force-dynamic";

const api = () => process.env.GITHUB_API || "https://api.github.com";
const fail = (message: string) => NextResponse.json({ status: "failed", message });

export async function POST(req: Request) {
  if (!appConfigured()) return fail("Sign-in is not set up on this server.");
  const dev = unseal<{ dc: string }>(decodeURIComponent(cookieOf(req, COOKIE.device) ?? ""));
  if (!dev) return fail("This sign-in expired. Start again.");
  const tok = await fetch(`${webBase()}/login/oauth/access_token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: process.env.GH_APP_CLIENT_ID, device_code: dev.dc, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }),
    signal: AbortSignal.timeout(15000),
  }).then((r) => r.json() as Promise<{ access_token?: string; error?: string; interval?: number }>).catch(() => ({} as { access_token?: string; error?: string; interval?: number }));
  if (!tok.access_token) {
    if (tok.error === "authorization_pending") return NextResponse.json({ status: "pending" });
    if (tok.error === "slow_down") return NextResponse.json({ status: "pending", interval: tok.interval ?? 10 });
    const res = fail(tok.error === "access_denied" ? "Sign-in was cancelled on GitHub." : tok.error === "expired_token" ? "The code expired. Start again." : "GitHub did not complete the sign-in.");
    res.cookies.delete(COOKIE.device);
    return res;
  }
  const me = await fetch(`${api()}/user`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) })
    .then((r) => r.json() as Promise<{ id?: number; login?: string }>).catch(() => ({} as { id?: number; login?: string }));
  if (!me.id || !me.login) return fail("Could not read your GitHub profile.");
  const installs = (await userInstallations(tok.access_token).catch(() => [])) ?? [];
  const res = NextResponse.json({ status: "ok", login: me.login, installed: installs.length > 0 });
  res.cookies.set(COOKIE.session, seal({ id: me.id, login: me.login, token: tok.access_token }), cookieOpts(req, 7 * 24 * 3600));
  res.cookies.delete(COOKIE.device);
  return res;
}
