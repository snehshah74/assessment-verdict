import { NextResponse } from "next/server";
import { go } from "@/lib/http.ts";
import { storeFor } from "@/lib/store.ts";
import { getViewer } from "@/lib/viewer.ts";
import { ingest } from "@/lib/pipeline.ts";
import { parseRepo } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const f = await req.formData();
  const repo = parseRepo(String(f.get("repo") ?? "")) ?? "";
  const back = (msg: string) => go(req, `/settings?repo=${encodeURIComponent(repo)}&msg=${encodeURIComponent(msg)}`);
  if (!repo) return back("Repo must look like owner/name");
  const v = await getViewer();
  const store = storeFor(v.ns);
  if (v.mode === "app") {
    if (!v.canSync) return back("Sign in and install the app to change settings.");
  } else {
    const admin = process.env.ADMIN_TOKEN;
    if (!admin) return back("Changes are off: ADMIN_TOKEN is not set on the server");
    if (String(f.get("token")) !== admin) return back("Wrong admin token. Nothing changed.");
  }
  const prev = await store.getConfig(repo);
  const modeRaw = f.get("whenNotAssessed");
  const mode = modeRaw === null ? prev.whenNotAssessed : modeRaw === "warn" ? "warn" : "block";
  const tierRaw = f.get("tier"); // field absent = leave as is; empty = unset
  const tier = tierRaw === null ? prev.tier : tierRaw === "" ? null : Math.min(3, Math.max(0, Number(tierRaw) | 0));
  const enforcementOn = f.has("enforcementOn") || !f.has("tier") ? (f.has("tier") ? f.get("enforcementOn") === "on" : prev.enforcementOn) : false;
  await store.setConfig(repo, { whenNotAssessed: mode, tier, enforcementOn }, v.login ?? "admin");
  // Re-decide stored items under the new setting; hash changes because the policy in force is in the record.
  for (const i of await store.list(repo)) await ingest(i.snapshot, i.source, i.attempts, Date.now(), true, v.ns);
  return back("Saved and logged");
}
