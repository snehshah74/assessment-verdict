import crypto from "node:crypto";

const api = () => process.env.GITHUB_API || "https://api.github.com";
export const webBase = () => process.env.GITHUB_WEB || "https://github.com";

// The GitHub App (read-only: Pull requests, Checks, Metadata). Created once by the operator; customers install it.
export const appConfigured = () =>
  !!(process.env.GH_APP_ID && process.env.GH_APP_PRIVATE_KEY && process.env.GH_APP_CLIENT_ID && process.env.GH_APP_CLIENT_SECRET && process.env.GH_APP_WEBHOOK_SECRET && process.env.SESSION_SECRET);

const b64u = (x: Buffer | string) => Buffer.from(x).toString("base64url");
const privateKey = () => (process.env.GH_APP_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");

export function appJwt(nowMs = Date.now()): string {
  const iat = Math.floor(nowMs / 1000) - 60; // clock drift allowance
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64u(JSON.stringify({ iat, exp: iat + 9 * 60, iss: process.env.GH_APP_ID }));
  const sig = crypto.createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey());
  return `${head}.${body}.${b64u(sig)}`;
}

const cache = new Map<number, { token: string; exp: number }>();
export async function installationToken(id: number): Promise<string> {
  const hit = cache.get(id);
  if (hit && hit.exp - Date.now() > 120_000) return hit.token;
  const res = await fetch(`${api()}/app/installations/${id}/access_tokens`, {
    method: "POST",
    headers: { authorization: `Bearer ${appJwt()}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`GitHub would not issue a token for installation ${id} (${res.status}). It may have been uninstalled.`);
  const j = (await res.json()) as { token: string; expires_at: string };
  cache.set(id, { token: j.token, exp: Date.parse(j.expires_at) });
  return j.token;
}

// Which token to use for a namespace: the owner's token for "server", an installation token for "i:<id>".
export async function tokenFor(ns: string): Promise<string | undefined> {
  if (ns.startsWith("i:")) return installationToken(Number(ns.slice(2)));
  if (ns === "server") return process.env.GITHUB_TOKEN;
  return undefined;
}

export interface Install { id: number; login: string }
const instCache = new Map<string, { at: number; list: Install[] }>();
export async function userInstallations(userToken: string): Promise<Install[] | null> {
  const hit = instCache.get(userToken);
  if (hit && Date.now() - hit.at < 60_000) return hit.list;
  const res = await fetch(`${api()}/user/installations?per_page=100`, { headers: { authorization: `Bearer ${userToken}`, accept: "application/vnd.github+json" }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (res.status === 401) return null; // signed out or token expired
  if (!res.ok) throw new Error(`GitHub returned ${res.status} for the installation list.`);
  const j = (await res.json()) as { installations: { id: number; account: { login: string }; app_id?: number }[] };
  const list = j.installations.filter((i) => !i.app_id || String(i.app_id) === process.env.GH_APP_ID).map((i) => ({ id: i.id, login: i.account.login }));
  if (list.length) instCache.set(userToken, { at: Date.now(), list }); // never cache "none": the person may be installing right now
  return list;
}

export const forgetInstallations = (userToken: string) => { instCache.delete(userToken); };
