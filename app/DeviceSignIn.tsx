"use client";
import { useEffect, useRef, useState } from "react";

type Step = { kind: "idle" } | { kind: "starting" } | { kind: "wait"; code: string; url: string } | { kind: "error"; message: string };

// GitHub's device sign-in: show a short code, the person types it on github.com, and this page waits for GitHub to confirm.
export default function DeviceSignIn({ label = "Sign in with GitHub" }: { label?: string }) {
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  async function start() {
    setStep({ kind: "starting" });
    const r = await fetch("/api/auth/device/start", { method: "POST" }).then((x) => x.json()).catch(() => null);
    if (!r || r.error) return setStep({ kind: "error", message: r?.error ?? "Could not reach the server. Try again." });
    setStep({ kind: "wait", code: r.userCode, url: r.url });
    let wait = Math.max(r.interval, 5) * 1000;
    const until = Date.now() + r.expiresIn * 1000;
    while (live.current && Date.now() < until) {
      await new Promise((ok) => setTimeout(ok, wait));
      if (!live.current) return;
      const p = await fetch("/api/auth/device/poll", { method: "POST" }).then((x) => x.json()).catch(() => ({ status: "pending" }));
      if (p.status === "ok") { window.location.href = "/?msg=" + encodeURIComponent(`Signed in as ${p.login}.`); return; }
      if (p.status === "failed") return setStep({ kind: "error", message: p.message });
      if (p.interval) wait = p.interval * 1000;
    }
    if (live.current) setStep({ kind: "error", message: "The code expired. Start again." });
  }

  if (step.kind === "wait") {
    return (
      <div className="device">
        <p className="mute">Enter this code on GitHub to finish signing in.</p>
        <div className="row">
          <span className="devcode" aria-label="Your sign-in code">{step.code}</span>
          <button className="alt" onClick={() => { navigator.clipboard?.writeText(step.code); setCopied(true); }}>{copied ? "Copied" : "Copy code"}</button>
          <a className="btn" href={step.url} target="_blank" rel="noopener noreferrer">Open GitHub</a>
        </div>
        <p className="mute" style={{ fontSize: 13 }}>Waiting for you to approve it. This page signs you in by itself.</p>
      </div>
    );
  }
  return (
    <div className="device">
      <button className="btn" onClick={start} disabled={step.kind === "starting"}>{step.kind === "starting" ? "Starting" : label}</button>
      {step.kind === "error" && <p className="note err" style={{ marginTop: 12 }}>{step.message}</p>}
    </div>
  );
}
