import { NextResponse } from "next/server";
import { go } from "@/lib/http.ts";
import { getViewer } from "@/lib/viewer.ts";
import { tokenFor } from "@/lib/ghapp.ts";
import { describeSync, markSynced, syncInstallation, syncRepo } from "@/lib/sync.ts";
import { parseRepo } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";

const back = (req: Request, repo: string, key: "error" | "msg", text: string) =>
  go(req, `/?${repo ? `repo=${encodeURIComponent(repo)}&` : ""}${key}=${encodeURIComponent(text)}`);

export async function POST(req: Request) {
  const form = await req.formData();
  const raw = String(form.get("repo") ?? "").trim();
  const v = await getViewer();
  if (!v.canSync) return back(req, "", "error", v.mode === "app" ? "Sign in with GitHub and install the app first." : "Cannot sync.");
  const all = new URL(req.url).searchParams.get("all") === "1"; // the "all repositories" button never carries a repo
  const repo = !all && raw ? parseRepo(raw) : null;
  if (!all && raw && !repo) return back(req, raw, "error", `“${raw}” is not a repository. Use owner/name, for example acme/shop.`);
  try {
    const token = await tokenFor(v.ns);
    if (v.mode === "app" && !repo) {
      const r = await syncInstallation(v.ns, token!);
      markSynced(v.ns);
      return back(req, "", r.results.some((x) => x.error) ? "error" : "msg", describeSync(r));
    }
    if (!repo) return back(req, "", "error", "Type a repository first, as owner/name, for example acme/shop.");
    const r = await syncRepo(v.ns, repo, token);
    if (r.ok === 0 && r.failed.length === 0) return back(req, repo, "error", "That repo has no pull requests yet.");
    return back(req, repo, "msg", `Synced ${r.ok} pull request${r.ok === 1 ? "" : "s"}${r.failed.length ? `; ${r.failed.length} failed (#${r.failed.join(", #")})` : ""}.`);
  } catch (e) {
    return back(req, repo ?? "", "error", (e as Error).message);
  }
}
