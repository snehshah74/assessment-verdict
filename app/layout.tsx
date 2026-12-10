import "./globals.css";
import type { ReactNode } from "react";
import { getViewer } from "@/lib/viewer.ts";
export const metadata = {
  title: "Assessment verdict",
  description: "Release verdicts that can say: could not assess",
  verification: { google: "aaxR9oqUD7XuXs8XM_QNKf2esKvr-7Q7pSxwIj1B8DE" }, // Search Console ownership tag (public)
};
export const dynamic = "force-dynamic";
export default async function Root({ children }: { children: ReactNode }) {
  const v = await getViewer();
  return (
    <html lang="en"><body>
      <div className="shell">
        <aside className="side">
          <div className="brand"><span className="logo"><i /></span>Assessment verdict</div>
          <nav className="nav">
            <small>Workspace</small>
            <a href="/">Pull requests</a>
            <a href="/settings">Settings and audit log</a>
          </nav>
          {v.mode === "app" && (
            <div className="acct">
              {v.signedIn ? (
                <>
                  <div className="mute">Signed in as <b>{v.login}</b></div>
                  {v.installs.length > 1 && <div className="insts">{v.installs.map((i) => <a key={i.id} href={`/api/inst?id=${i.id}`} className={i.id === v.inst?.id ? "on" : ""}>{i.login}</a>)}</div>}
                  <form method="post" action="/api/auth/logout"><button className="alt">Sign out</button></form>
                </>
              ) : <a className="btn" href="/api/auth/login">Sign in with GitHub</a>}
            </div>
          )}
        </aside>
        <main>{children}</main>
      </div>
    </body></html>
  );
}
