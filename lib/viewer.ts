import { cookies } from "next/headers";
import { appConfigured, userInstallations, type Install } from "./ghapp.ts";
import { COOKIE, unseal, type Session } from "./session.ts";

export interface Viewer {
  mode: "app" | "single";
  signedIn: boolean;
  login?: string;
  installs: Install[];
  inst?: Install;
  ns: string;        // where this person's data lives
  canSync: boolean;
  needsInstall: boolean;
}

// Who is looking, and which data they may see. In "app" mode a person sees only the installations GitHub
// says they can access. In "single" mode (no GitHub App configured) there is one owner namespace.
export async function getViewer(opts: { inst?: string; sample?: boolean } = {}): Promise<Viewer> {
  const instParam = opts.inst;
  if (!appConfigured()) return { mode: "single", signedIn: false, installs: [], ns: "server", canSync: true, needsInstall: false };
  const jar = await cookies();
  const sess = unseal<Session>(jar.get(COOKIE.session)?.value);
  const anon = jar.get(COOKIE.anon)?.value;
  const guest: Viewer = { mode: "app", signedIn: false, installs: [], ns: anon ? `a:${anon}` : "a:none", canSync: false, needsInstall: false };
  if (opts.sample && anon) return { ...guest, signedIn: !!sess, installs: [], ns: `a:${anon}`, canSync: false };
  if (!sess) return guest;
  let installs: Install[] | null = null;
  try { installs = await userInstallations(sess.token); } catch { installs = []; }
  if (installs === null) return guest; // token no longer valid: treat as signed out
  const want = Number(instParam || jar.get(COOKIE.inst)?.value || 0);
  const inst = installs.find((i) => i.id === want) ?? installs[0];
  return { mode: "app", signedIn: true, login: sess.login, installs, inst, ns: inst ? `i:${inst.id}` : `a:${anon ?? "none"}`, canSync: !!inst, needsInstall: !inst };
}
