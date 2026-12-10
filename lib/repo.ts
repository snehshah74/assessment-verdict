// Accepts "owner/name", "https://github.com/owner/name", "github.com/owner/name.git", with stray spaces.
export function parseRepo(input: string | null | undefined): string | null {
  let s = (input ?? "").trim().replace(/^https?:\/\//i, "").replace(/^(www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  s = s.split(/[/?#]/).slice(0, 2).join("/");
  return /^[\w.-]+\/[\w.-]+$/.test(s) ? s : null;
}
export const PLACEHOLDER_REPO = "example-org/example-repo";
