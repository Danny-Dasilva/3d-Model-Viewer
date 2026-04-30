import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page-not-found">
      <p>Project not found.</p>
      <Link href="/">Back to projects</Link>
    </main>
  );
}
