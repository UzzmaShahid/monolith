'use client';
import { useRouter } from 'next/navigation';
import { useDispatch } from 'react-redux';
import { call, loadSession, session, useSend, useUser } from '@/lib/store';
import { ROLE, ints } from '@/lib/format';
import { useWords } from '@/lib/words';
import { values } from '@/components/auth';
import { Field, Head } from '@/components/ui';
export default function Account() {
  const u = useUser(), { t } = useWords(), { send, busy } = useSend(), dispatch = useDispatch<any>(), router = useRouter();
  const again = () => dispatch(loadSession());
  return <><Head stone="band" title={u.name} sub={<bdi>{ROLE[u.role]}{u.company && `, ${u.company.name}`}</bdi>}><button className="btn gold" onClick={async () => { try { await call('POST', '/auth/logout'); } finally { dispatch(session({ user: null, unread: 0 })); router.push('/login'); } }}>{t('Log out')}</button></Head><main className="main"><div className="cols">
    <div className="stack" style={{ gap: 24 }}>{u.role === 'engineer' && <section className="card pad stack"><h2>{t('Language')}</h2><div className="tabs" role="group">{[['en', 'English'], ['ur', 'اردو']].map(([l, n]) => <button key={l} aria-pressed={u.language === l} disabled={busy} onClick={async () => { if (await send('PATCH', '/me', { language: l })) again(); }}>{n}</button>)}</div></section>}
      <form className="card pad stack" dir="ltr" onSubmit={async (e) => { if (await send('PATCH', '/me', values(e), 'Saved')) again(); }}><h2>You</h2><Field label="Name"><input data-check="words" name="name" defaultValue={u.name} required maxLength={120} /></Field><button className="btn" disabled={busy}>Save</button></form>
      {u.role === 'owner' && <form className="card pad stack" onSubmit={async (e) => { const v = values(e); if (await send('PATCH', '/company', { name: v.company, managerLimit: ints(v.limit) }, 'Saved')) again(); }}><h2>Company</h2><Field label="Name"><input data-check="words" name="company" defaultValue={u.company!.name} required maxLength={120} /></Field><Field label="Managers can approve up to, Rs" hint="Only orders without warnings. 0 means you approve everything."><input name="limit" type="number" min="0" step="1" defaultValue={u.company!.managerLimit} required /></Field><button className="btn" disabled={busy}>Save</button></form>}</div>
    <form className="card pad stack" dir="ltr" onSubmit={async (e) => { const f = e.currentTarget, v = values(e); if (await send('POST', '/me/password', v, 'Password changed')) f.reset(); }}><h2>Password</h2><input type="email" autoComplete="username" value={u.email} readOnly hidden /><Field label="Current password"><input name="current" type="password" autoComplete="current-password" required /></Field><Field label="New password" hint="8 or more, with a number"><input data-check="password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field><button className="btn" disabled={busy}>Change</button></form>
  </div></main></>;
}
