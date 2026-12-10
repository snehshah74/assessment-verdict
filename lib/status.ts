import { ghStatus, type GhStatus } from "./github.ts";
export interface Status { github: GhStatus; token: boolean; admin: boolean; webhook: boolean; api: boolean; persistent: boolean }
export async function getStatus(): Promise<Status> {
  return {
    github: await ghStatus(process.env.GITHUB_TOKEN),
    token: !!process.env.GITHUB_TOKEN, admin: !!process.env.ADMIN_TOKEN, webhook: !!process.env.WEBHOOK_SECRET, api: !!process.env.API_TOKEN,
    persistent: !!process.env.DATA_DIR,
  };
}
