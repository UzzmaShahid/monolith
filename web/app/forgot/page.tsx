'use client';
import { useEffect, useState } from 'react';
import { AuthPage, values } from '@/components/auth';
import { Field } from '@/components/ui';
import { call } from '@/lib/store';
export default function Forgot() {
  const [done, setDone] = useState(false), [error, setError] = useState(''), [email, setEmail] = useState<boolean | null>(null);
  useEffect(() => { call('GET', '/auth/options').then((r) => setEmail(r.email)).catch((e) => setError(e.message)); }, []);
  if (email === false) return <AuthPage title="New password" sub="Email is not set up yet, so a link cannot be sent.">{null}</AuthPage>;
  return <AuthPage title={done ? 'Check your email' : 'New password'} sub={done ? 'If that email has an account, a link is on its way.' : undefined}>{!done && <form className="stack" onSubmit={async (e) => { const v = values(e); try { await call('POST', '/auth/forgot', v); setDone(true); } catch (x: any) { setError(x.message); } }}><Field label="Email"><input name="email" type="email" required autoComplete="username" /></Field>{error && <p className="error" role="alert">{error}</p>}<button className="btn tall" disabled={!email}>Send link</button></form>}</AuthPage>;
}
