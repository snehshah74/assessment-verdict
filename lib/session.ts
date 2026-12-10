import crypto from "node:crypto";

const key = () => crypto.createHash("sha256").update(process.env.SESSION_SECRET ?? "").digest();
export interface Session { id: number; login: string; token: string }

// Encrypted and authenticated (AES-256-GCM). The cookie is httpOnly, so page scripts cannot read it.
export function seal(data: unknown): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
}
export function unseal<T>(value: string | undefined): T | null {
  if (!value) return null;
  try {
    const b = Buffer.from(value, "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")) as T;
  } catch { return null; }
}
export const COOKIE = { session: "av_session", device: "av_device", inst: "av_inst", anon: "av_anon" } as const;
export const cookieOf = (req: Request, name: string) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1);
export const cookieOpts = (req: Request, maxAge: number) => ({ httpOnly: true, sameSite: "lax" as const, secure: (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https", path: "/", maxAge });
