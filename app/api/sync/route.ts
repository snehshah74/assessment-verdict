import { NextResponse } from "next/server";
import { fetchSnapshot, listPulls, newCtx, GhError } from "@/lib/github.ts";
import { ingest } from "@/lib/pipeline.ts";
import { store } from "@/lib/store.ts";
import { GH_TOKEN } from "@/lib/env.ts";
import { parseRepo } from "@/lib/repo.ts";
export const dynamic = "force-dynamic";

const back = (req: Request, repo: string, key: "error" | "msg", text: string) =>
  NextResponse.redirect(new URL(`/?repo=${encodeURIComponent(repo)}&${key}=${encodeURIComponent(text)}`, req.url), 303);

export async function POST(req: Request) {
  const form = await req.formData();
  const raw = String(form.get("repo") ?? "");
  const repo = parseRepo(raw);
  if (!repo) return back(req, raw.trim(), "error", raw.trim() ? `“${raw.trim()}” is not a repository. Use owner/name, for example acme/shop.` : "Type a repository first, as owner/name, for example acme/shop.");
  const cfg = store.getConfig(repo);
  const ctx = newCtx();
  let ok = 0;
  const failed: string[] = [];
  try {
    for (const n of await listPulls(repo, GH_TOKEN)) {
      try { ingest(await fetchSnapshot(repo, n, GH_TOKEN, cfg, ctx), "github"); ok++; }
      catch (e) {
        if (e instanceof GhError && (e.status === 401 || e.status === 403)) throw e; // stop: every call will fail the same way
        failed.push(`#${n}`);
      }
    }
  } catch (e) {
    return back(req, repo, "error", (e as Error).message);
  }
  if (ok === 0 && failed.length === 0) return back(req, repo, "error", "That repo has no pull requests yet.");
  return back(req, repo, "msg", `Synced ${ok} pull request${ok === 1 ? "" : "s"}${failed.length ? `; ${failed.length} failed (${failed.join(", ")})` : ""}.`);
}
