import { forgetInstallations } from "@/lib/ghapp.ts";
import { COOKIE, cookieOf, unseal, type Session } from "@/lib/session.ts";
import { go } from "@/lib/http.ts";
export const dynamic = "force-dynamic";

// GitHub sends people here after they install the app (the app's Setup URL). It never reads a sign-in code:
// it only refreshes the list of installations for someone who is already signed in.
export async function GET(req: Request) {
  const sess = unseal<Session>(decodeURIComponent(cookieOf(req, COOKIE.session) ?? ""));
  if (sess) { forgetInstallations(sess.token); return go(req, "/?msg=" + encodeURIComponent("App installed. Press Sync my repositories.")); }
  return go(req, "/");
}
