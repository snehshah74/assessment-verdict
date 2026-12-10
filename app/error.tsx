"use client";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="card" style={{ maxWidth: 520, margin: "60px auto" }}>
      <h1>Something went wrong</h1>
      <p>This page could not load. Your data is safe. Try again, and if it keeps happening, wait a minute: the server may be waking up.</p>
      <button onClick={reset}>Try again</button>
    </main>
  );
}
