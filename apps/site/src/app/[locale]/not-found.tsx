import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="container" style={{ paddingTop: 40 }}>
      <h1>404</h1>
      <p><Link href="/">SafarHub</Link></p>
    </div>
  );
}
