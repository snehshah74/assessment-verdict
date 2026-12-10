import { ghStatus, type GhStatus } from "./github.ts";
import { appConfigured } from "./ghapp.ts";
export interface Status { github: GhStatus; app: boolean; token: boolean; admin: boolean; webhook: boolean; persistent: boolean }
export async function getStatus(): Promise<Status> {
  return {
    github: await ghStatus(process.env.GITHUB_TOKEN),
    app: appConfigured(), token: !!process.env.GITHUB_TOKEN, admin: !!process.env.ADMIN_TOKEN,
    webhook: !!(process.env.WEBHOOK_SECRET || process.env.GH_APP_WEBHOOK_SECRET), persistent: !!process.env.DATA_DIR,
  };
}
