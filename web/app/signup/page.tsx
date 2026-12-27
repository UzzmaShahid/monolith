'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthPage, useEnter, values } from '@/components/auth';
import { Field } from '@/components/ui';
export default function Signup() {
  const { enter, error, busy } = useEnter(), [plan, setPlan] = useState('firm');
  useEffect(() => { const p = new URLSearchParams(location.search).get('plan'); if (p && ['site', 'firm', 'group'].includes(p)) setPlan(p); }, []);
  return <AuthPage title="Start free" sub="14 days. No card needed."><form className="stack" onSubmit={(e) => enter('/auth/signup', values(e))}>
    <Field label="Company name"><input data-check="words" name="company" autoComplete="organization" required maxLength={120} /></Field><Field label="Your name"><input data-check="person" name="name" autoComplete="name" required maxLength={120} /></Field><Field label="Email"><input name="email" type="email" autoComplete="username" required /></Field>
    <Field label="Password" hint="8 or more, with a number"><input data-check="password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
    <Field label="Plan"><select name="plan" value={plan} onChange={(e) => setPlan(e.target.value)}><option value="site">Site, 1 project</option><option value="firm">Firm, 5 projects</option><option value="group">Group, no limit</option></select></Field>
    {error && <p className="error" role="alert">{error}</p>}<button className="btn tall" disabled={busy}>Start</button><Link className="link" href="/login">I have an account</Link>
  </form></AuthPage>;
}
