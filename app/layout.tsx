import "./globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "Assessment verdict", description: "Release verdicts that can say: could not assess" };
export default function Root({ children }: { children: ReactNode }) {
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
        </aside>
        <main>{children}</main>
      </div>
    </body></html>
  );
}
