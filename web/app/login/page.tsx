'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { call } from '@/lib/store';
import { AuthPage, useEnter, values } from '@/components/auth';
import { Field } from '@/components/ui';
const demo = [['owner', 'Owner'], ['manager', 'Manager'], ['engineer', 'Site engineer'], ['subcontractor', 'Subcontractor'], ['client', 'Client'], ['platform_admin', 'Platform admin']];
export default function Login() {
  const { enter, error, busy } = useEnter(), [open, setOpen] = useState({ demo: false, email: false });
  useEffect(() => { call('GET', '/auth/options').then((r) => setOpen(r)).catch(() => {}); }, []);
  return <AuthPage title="Log in">
    <form className="stack" onSubmit={(e) => enter('/auth/login', values(e))}>
      <Field label="Email"><input name="email" type="email" autoComplete="username" required /></Field><Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
      {error && <p className="error" role="alert">{error}</p>}<button className="btn tall" disabled={busy}>Log in</button>
      <div className="row between">{open.email ? <Link className="link" href="/forgot">Forgot password</Link> : <span />}<Link className="link" href="/signup">Start free trial</Link></div>
    </form>
    {open.demo && <section className="stack tight"><h2 style={{ fontSize: 19 }}>Look around as</h2><div className="row tight">{demo.map(([r, n]) => <button key={r} className="btn line" disabled={busy} onClick={() => enter('/auth/demo', { role: r })}>{n}</button>)}</div></section>}
  </AuthPage>;
}
