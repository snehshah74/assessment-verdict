import "./globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "Assessment verdict", description: "Release verdicts that can say: could not assess" };
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en"><body>
      <header className="top"><b>Assessment verdict</b><a href="/">Pull requests</a><a href="/settings">Settings and audit log</a></header>
      <main>{children}</main>
    </body></html>
  );
}
