import { go } from "@/lib/http.ts";
import { getViewer } from "@/lib/viewer.ts";
import { COOKIE, cookieOpts } from "@/lib/session.ts";
export const dynamic = "force-dynamic";
// Switch which installation (account or organization) the dashboard shows. Only ones GitHub says you can access.
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const v = await getViewer({ inst: id });
  const res = go(req, "/");
  if (v.inst && String(v.inst.id) === id) res.cookies.set(COOKIE.inst, id, cookieOpts(req, 30 * 24 * 3600));
  return res;
}
