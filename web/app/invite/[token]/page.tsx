'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthPage, useEnter, values } from '@/components/auth';
import { Field } from '@/components/ui';
import { call } from '@/lib/store';
import { ROLE } from '@/lib/format';
export default function Invite() {
  const { token } = useParams<{ token: string }>(), { enter, error, busy, setError } = useEnter(), [i, setI] = useState<any>(null);
  useEffect(() => { call('GET', `/invites/${token}`).then((r) => setI(r.invite)).catch((e) => setError(e.message)); }, [token]); // eslint-disable-line
  if (!i) return <AuthPage title={error ? 'Invite closed' : 'One moment'} sub={error}>{null}</AuthPage>;
  return <AuthPage title={`Join ${i.company}`} sub={ROLE[i.role]}><form className="stack" onSubmit={(e) => { const { name, password } = values(e); enter(`/invites/${token}`, { name, password }); }}><Field label="Your name"><input data-check="words" name="name" defaultValue={i.name} required maxLength={120} autoComplete="name" /></Field><Field label="Email"><input type="email" value={i.email} readOnly autoComplete="username" /></Field><Field label="Choose a password" hint="8 or more, with a number"><input data-check="password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>{error && <p className="error" role="alert">{error}</p>}<button className="btn tall" disabled={busy}>Join</button></form></AuthPage>;
}
