import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { appConfigured, webBase } from "@/lib/ghapp.ts";
import { COOKIE, cookieOpts } from "@/lib/session.ts";
import { go, publicOrigin } from "@/lib/http.ts";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!appConfigured()) return go(req, "/?error=" + encodeURIComponent("Sign-in is not set up on this server."));
  const state = crypto.randomBytes(16).toString("hex");
  const url = new URL(`${webBase()}/login/oauth/authorize`);
  url.searchParams.set("client_id", process.env.GH_APP_CLIENT_ID!);
  url.searchParams.set("redirect_uri", `${publicOrigin(req)}/api/auth/callback`);
  url.searchParams.set("state", state);
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(COOKIE.state, state, cookieOpts(req, 600));
  return res;
}
