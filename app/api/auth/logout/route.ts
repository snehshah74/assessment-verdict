import { go } from "@/lib/http.ts";
import { COOKIE } from "@/lib/session.ts";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const res = go(req, "/");
  for (const c of [COOKIE.session, COOKIE.inst]) res.cookies.delete(c);
  return res;
}
