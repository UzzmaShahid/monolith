'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode, type FormEvent } from 'react';
import { useDispatch } from 'react-redux';
import Link from 'next/link';
import { call, session } from '@/lib/store';

export const AuthPage = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => <div className="auth"><div className="hero" style={{ padding: 'clamp(20px,4vw,48px)' }}><Link href="/" className="logo">MONOLITH</Link></div><main className="side"><div><h1 style={{ fontSize: 'clamp(32px,4vw,46px)' }}>{title}</h1>{sub && <p style={{ marginTop: 10, fontSize: 18 }}>{sub}</p>}</div>{children}</main></div>;
export function useEnter() {
  const router = useRouter(), dispatch = useDispatch();
  const [error, setError] = useState(''), [busy, setBusy] = useState(true);
  // The button waits until the page is ready, so a password can never end up in the address bar.
  useEffect(() => setBusy(false), []);
  async function enter(url: string, body: unknown) {
    setBusy(true); setError('');
    try { const r = await call('POST', url, body); dispatch(session({ user: r.user, unread: 0 })); router.push(r.user.role === 'platform_admin' ? '/admin' : '/app'); }
    catch (e: any) { setError(e.message); setBusy(false); }
  }
  return { enter, error, busy, setError, setBusy };
}
export const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };
