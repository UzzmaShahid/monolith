'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useDispatch } from 'react-redux';
import { io } from 'socket.io-client';
import { call, loadSession, refresh, toast, unread, useApp, store } from '@/lib/store';
import { useWords } from '@/lib/words';

const NAV: Record<string, [string, string][]> = {
  owner: [['/app', 'Today'], ['/app/projects', 'Sites'], ['/app/orders', 'Orders'], ['/app/claims', 'Claims'], ['/app/suppliers', 'Suppliers'], ['/app/team', 'Team'], ['/app/history', 'History'], ['/app/billing', 'Plan']],
  manager: [['/app', 'Today'], ['/app/projects', 'Sites'], ['/app/orders', 'Orders'], ['/app/claims', 'Claims'], ['/app/suppliers', 'Suppliers'], ['/app/team', 'Team']],
  engineer: [['/app', 'Home'], ['/app/orders', 'Orders'], ['/app/orders/new', 'Get material'], ['/app/account', 'Account']],
  subcontractor: [['/app', 'My claims']], client: [['/app', 'My building']], platform_admin: [['/admin', 'Customers']],
};
export function Shell({ children }: { children: ReactNode }) {
  const { user, ready, count } = { user: useApp((s) => s.user), ready: useApp((s) => s.ready), count: useApp((s) => s.unread) };
  const path = usePathname(), router = useRouter(), dispatch = useDispatch<any>(), { t, ur } = useWords();
  useEffect(() => { dispatch(loadSession()); }, [dispatch]);
  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace('/login');
    else if (user.role === 'platform_admin' && !path.startsWith('/admin') && !['/app/account', '/app/notes'].includes(path)) router.replace('/admin');
    else if (user.role !== 'platform_admin' && path.startsWith('/admin')) router.replace('/app');
  }, [ready, user, path, router]);
  const id = user?.id;
  useEffect(() => {
    if (!id) return;
    // The browser gets a fresh one-minute ticket for every connection.
    const s = io(process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000', { auth: (cb) => { call('GET', '/me/socket').then((r) => cb({ ticket: r.ticket })).catch(() => cb({})); } });
    let wait: any;
    const again = () => { clearTimeout(wait); wait = setTimeout(() => dispatch(refresh()), 250); };
    s.on('changed', again);
    s.io.on('reconnect', again);
    s.on('connect_error', () => { setTimeout(() => { if (!s.active) s.connect(); }, 5000); });
    s.on('note', (n) => { dispatch(unread(store.getState().unread + 1)); dispatch(toast({ text: n.text })); });
    return () => { clearTimeout(wait); s.io.off('reconnect', again); s.disconnect(); };
  }, [id, dispatch]);
  if (!ready || !user) return <div className="main" role="status">Loading</div>;
  const links = NAV[user.role], on = (h: string) => (h === '/app' || h === '/app/orders/new' ? path === h : path === h || (path.startsWith(h + '/') && path !== '/app/orders/new'));
  const c = user.company, ended = c && ['suspended', 'cancelled'].includes(c.status), late = c?.status === 'past_due';
  const days = c?.status === 'trialing' && c.trialEndsAt ? Math.max(0, Math.ceil((+new Date(c.trialEndsAt) - Date.now()) / 864e5)) : null;
  return <div className={user.role === 'engineer' ? 'withbar' : ''} dir={ur ? 'rtl' : 'ltr'} lang={ur ? 'ur' : 'en'}>
    <div className="top" dir="ltr">
      <Link href={links[0][0]} className="logo">MONOLITH</Link>
      <nav className="nav" aria-label="Main">{links.map(([h, l]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined} dir="auto">{t(l)}</Link>)}</nav>
      <span className="row tight" style={{ marginLeft: 'auto', flexWrap: 'nowrap' }}>
        <Link href="/app/notes" className="navbtn" aria-label={`News, ${count} new`}>News{count > 0 && <span className="dot">{count > 99 ? '99+' : count}</span>}</Link>
        <Link href="/app/account" className="navbtn"><span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</span></Link>
      </span>
    </div>
    {user.role === 'owner' && (ended || late || (days !== null && days <= 5)) && path !== '/app/billing' && <div className="notice"><span>{ended ? 'Your plan has ended. You can look, but not change anything.' : late ? 'Your last payment failed.' : `${days} ${days === 1 ? 'day' : 'days'} left in your free trial.`}</span><Link href="/app/billing">Open plan</Link></div>}
    {children}
    {user.role === 'engineer' && <nav className="tabbar" aria-label="Main, phone">{links.map(([h, l]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined}>{t(l)}</Link>)}</nav>}
  </div>;
}
