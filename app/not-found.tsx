import Link from "next/link";
export default function NotFound() {
  return (
    <main className="card" style={{ maxWidth: 520, margin: "60px auto" }}>
      <h1>Not found</h1>
      <p>That page or pull request is not here. It may not be synced yet.</p>
      <Link href="/">Back to the dashboard</Link>
    </main>
  );
}
