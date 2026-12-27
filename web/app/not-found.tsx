import Link from 'next/link';
export default function NotFound() { return <div className="hero" style={{ minHeight: '100dvh', padding: '20vh var(--pad)' }}><h1>Page not found</h1><p style={{ margin: '20px 0' }}><Link className="btn gold" href="/">Go home</Link></p></div>; }
