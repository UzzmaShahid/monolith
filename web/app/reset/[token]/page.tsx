'use client';
import { useParams } from 'next/navigation';
import { AuthPage, useEnter, values } from '@/components/auth';
import { Field } from '@/components/ui';
export default function Reset() {
  const { token } = useParams<{ token: string }>(), { enter, error, busy } = useEnter();
  return <AuthPage title="New password"><form className="stack" onSubmit={(e) => enter('/auth/reset', { ...values(e), token })}><Field label="Password" hint="8 or more, with a number"><input data-check="password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>{error && <p className="error" role="alert">{error}</p>}<button className="btn tall" disabled={busy}>Save</button></form></AuthPage>;
}
