export const LABEL: Record<string, string> = { authorized: "Authorized", denied: "Denied", cannot_assess: "Could not assess", awaiting_approval: "Awaiting approval" };
export const WHO: Record<string, string> = { checker: "Release checker", repo: "Your repo", org: "Org admin" };
export const COLOR: Record<string, string> = { authorized: "var(--ok)", denied: "var(--bad)", cannot_assess: "var(--gap)", awaiting_approval: "var(--warn)" };
export const MERGE = (m: string) => (m === "blocks" ? "Blocks merge" : m === "warns" ? "Warns only" : "Does not stop merge");
