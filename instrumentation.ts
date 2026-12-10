// On a long-running server (Railway, a container) retry due items every minute, in the same process.
// Set RETRY_TIMER=off to disable, for example when an external scheduler calls /api/cron/retry instead.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.RETRY_TIMER === "off" || process.env.VERCEL) return;
  const { runDueRetries } = await import("./lib/retry.ts");
  let running = false;
  setInterval(async () => {
    if (running) return; // never overlap runs
    running = true;
    try { await runDueRetries(); } catch (e) { console.error("retry timer:", (e as Error).message); } finally { running = false; }
  }, 60_000).unref();
}
