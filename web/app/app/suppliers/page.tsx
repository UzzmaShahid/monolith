'use client';
import { useState, type FormEvent } from 'react';
import { useData, useSend } from '@/lib/store';
import { rs } from '@/lib/format';
import { Empty, Field, Head, Sheet, Wait } from '@/components/ui';
export default function Suppliers() {
  const { data: d, error } = useData('/suppliers'), { send, busy } = useSend(), [edit, setEdit] = useState<any>(null), [near, setNear] = useState('');
  if (!d) return <Wait error={error} />;
  const close = () => { setEdit(null); setNear(''); };
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    try { if (await send(edit.id ? 'PATCH' : 'POST', edit.id ? `/suppliers/${edit.id}` : '/suppliers', { name: f.get('name'), phone: f.get('phone'), sure: !!near }, 'Saved', ['SIMILAR'])) close(); } catch (x: any) { setNear(x.message); }
  };
  return <><Head title="Suppliers" sub="Who delivers what they bill"><button className="btn gold" onClick={() => setEdit({})}>Add supplier</button></Head><main className="main"><div className="grid">{d.suppliers.map((s: any) => { const good = s.bills - s.short; return <article key={s.id} className="card"><div style={{ display: 'flex', height: 72 }} aria-hidden="true">{s.bills ? <><div className="turq" style={{ flex: good }} /><div className="rhodo" style={{ flex: s.short }} /></> : <div className="marble" style={{ flex: 1 }} />}</div><div className="pad"><h2 className="break">{s.name}</h2><p className={`strong ${s.short ? 'bad' : 'good'}`} style={{ marginTop: 8 }}>{!s.bills ? 'No bills yet' : s.short ? `Wrong bill ${s.short} of ${s.bills} times` : `${s.bills} of ${s.bills} correct`}</p>{s.saved > 0 && <p>{rs(s.saved)} saved</p>}<div className="row between">{s.phone ? <a className="link" href={`tel:${s.phone}`}>{s.phone}</a> : <span className="soft">No phone</span>}<button className="link" onClick={() => setEdit(s)} aria-label={`Edit ${s.name}`}>Edit</button></div></div></article>; })}</div>{!d.suppliers.length && <Empty>No suppliers yet.</Empty>}</main>
    <Sheet open={!!edit} onClose={close} title={edit?.id ? 'Edit supplier' : 'Add supplier'}><form className="stack" onSubmit={save} onChange={() => setNear('')}><Field label="Name"><input name="name" data-check="words" defaultValue={edit?.name} required maxLength={120} /></Field><Field label="Phone (WhatsApp)"><input name="phone" type="tel" data-check="phone" defaultValue={edit?.phone} maxLength={20} placeholder="0300 1234567" /></Field>{near && <p className="error" role="alert">{near}</p>}<button className="btn tall" disabled={busy}>{near ? 'No, save as a new one' : 'Save'}</button></form></Sheet></>;
}
