"use client";
export default function RepoSwitch({ repos, current, sq }: { repos: string[]; current: string; sq: string }) {
  if (repos.length < 2) return <h1 className="mono rtitle">{current || "No repository yet"}</h1>;
  return (
    <select className="rsel" value={current} aria-label="Repository" onChange={(e) => { window.location.href = `/?repo=${encodeURIComponent(e.target.value)}${sq}`; }}>
      {repos.map((r) => <option key={r} value={r}>{r}</option>)}
    </select>
  );
}
