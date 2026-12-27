'use client';
import { useRouter } from 'next/navigation';
import { useSend } from '@/lib/store';
import { CATS, cap, ints, todayISO } from '@/lib/format';
import { Field, Head } from '@/components/ui';
export default function NewSite() {
  const router = useRouter(), { send, busy } = useSend();
  return <><Head title="New site" /><main className="main"><form className="card pad stack" style={{ maxWidth: 720, gap: 20 }} onSubmit={async (e) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const r = await send('POST', '/projects', { name: f.get('name'), location: f.get('location'), handover: f.get('handover') || undefined, floors: ints(f.get('floors')), budget: Object.fromEntries(CATS.map((c) => [c, ints(f.get(c))])) }, 'Site added');
    if (r) router.push(`/app/projects/${r.project.id}`);
  }}><Field label="Name"><input data-check="words" name="name" required maxLength={120} /></Field><Field label="Where"><input data-check="words" name="location" maxLength={160} /></Field><div className="two"><Field label="Floors"><input name="floors" type="number" inputMode="numeric" step="1" min="1" max="120" defaultValue={2} required /></Field><Field label="Handover"><input name="handover" type="date" min={todayISO()} max={todayISO(9000)} /></Field></div>
    <h2>Budget, Rs</h2><div className="two">{CATS.map((c) => <Field key={c} label={cap(c)}><input name={c} type="number" inputMode="numeric" min="0" step="1" defaultValue={0} required /></Field>)}</div><button className="btn tall" disabled={busy}>Add site</button></form></main></>;
}
