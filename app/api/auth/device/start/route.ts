import { NextResponse } from "next/server";
import { appConfigured, webBase } from "@/lib/ghapp.ts";
import { COOKIE, cookieOpts, seal } from "@/lib/session.ts";
export const dynamic = "force-dynamic";

// Sign-in with GitHub's device flow: the person enters a short code on github.com, and nothing is ever
// redirected back to this site. The secret device code stays in an encrypted cookie; the page only gets the short user code.
export async function POST(req: Request) {
  if (!appConfigured()) return NextResponse.json({ error: "Sign-in is not set up on this server." }, { status: 503 });
  const r = await fetch(`${webBase()}/login/device/code`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: process.env.GH_APP_CLIENT_ID }),
    signal: AbortSignal.timeout(15000),
  }).then((x) => x.json() as Promise<{ device_code?: string; user_code?: string; verification_uri?: string; expires_in?: number; interval?: number; error?: string; error_description?: string }>).catch(() => null);
  if (!r?.device_code || !r.user_code) {
    const why = r?.error === "device_flow_disabled" ? "Device sign-in is switched off for this GitHub App. Turn on \"Enable Device Flow\" in its settings." : r?.error_description || "GitHub did not start the sign-in. Try again.";
    return NextResponse.json({ error: why }, { status: 502 });
  }
  const expiresIn = r.expires_in ?? 900;
  const res = NextResponse.json({ userCode: r.user_code, url: r.verification_uri ?? `${webBase()}/login/device`, interval: r.interval ?? 5, expiresIn });
  res.cookies.set(COOKIE.device, seal({ dc: r.device_code }), cookieOpts(req, expiresIn));
  return res;
}
