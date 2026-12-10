export const DEFAULT_REPO = process.env.REPO || "example-org/example-repo";
export const GH_TOKEN = process.env.GITHUB_TOKEN;
export const okRepo = (r: string) => /^[\w.-]+\/[\w.-]+$/.test(r);
export function bearerOk(req: Request, secret?: string) {
  if (!secret) return false; // fail closed: no secret configured, no access
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
