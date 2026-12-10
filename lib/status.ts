import { ghStatus, type GhStatus } from "./github.ts";
import { appConfigured } from "./ghapp.ts";
export interface Status { github: GhStatus; app: boolean; token: boolean; admin: boolean; webhook: boolean; persistent: boolean }
let memo: { at: number; v: GhStatus } | null = null;
export async function getStatus(): Promise<Status> {
  // One GitHub call per half minute, not one per page view.
  if (!memo || Date.now() - memo.at > 30_000) memo = { at: Date.now(), v: await ghStatus(process.env.GITHUB_TOKEN) };
  return {
    github: memo.v,
    app: appConfigured(), token: !!process.env.GITHUB_TOKEN, admin: !!process.env.ADMIN_TOKEN,
    webhook: !!(process.env.WEBHOOK_SECRET || process.env.GH_APP_WEBHOOK_SECRET), persistent: !!(process.env.DATABASE_URL || process.env.DATA_DIR),
  };
}
