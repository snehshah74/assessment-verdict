import { NextResponse } from "next/server";
// Behind a proxy (Render) the request URL shows the internal address, e.g. http://localhost:10000.
// Redirects must go to the address the visitor used, so read it from the forwarded headers.
export function publicOrigin(req: Request): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  if (!host) return new URL(req.url).origin;
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() || (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto}://${host.split(",")[0].trim()}`;
}
export const go = (req: Request, path: string) => NextResponse.redirect(new URL(path, publicOrigin(req)), 303);
