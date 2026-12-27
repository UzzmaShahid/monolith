'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useData, useSend, useUser } from '@/lib/store';
import { UNITS, cleanNum, num, todayISO, whole } from '@/lib/format';
import { useWords } from '@/lib/words';
import { Field, Head, Sheet, Wait } from '@/components/ui';
import { SupplierPick, Twin } from '@/components/decide';
const ITEMS: [string, string, number, string, number][] = [['Cement', 'bags', 100, 'cement', 50], ['Steel bars', 'tonnes', 1, 'lapis', 1], ['Bricks', 'pieces', 1000, 'rhodo', 1000], ['Sand', 'truckloads', 1, 'pyrite', 1]];
export default function NewOrder() {
  const u = useUser(), { t } = useWords(), { data: d, error } = useData('/projects'), { send, busy } = useSend();
  const [i, setI] = useState(0), [qty, setQty] = useState('100'), [sent, setSent] = useState<any>(null), [unitName, setUnit] = useState(''), [twin, setTwin] = useState<any>(null), money = u.role !== 'engineer';
  if (!d) return <Wait error={error} />;
  const other = i === ITEMS.length, step = other ? 1 : ITEMS[i][4], sites = d.projects.filter((p: any) => p.status === 'active'), n = Number(qty) || 0, unit = other ? unitName : ITEMS[i][1], half = whole(unit) && !Number.isInteger(n);
  const save = async (body: any) => { try { const r = await send('POST', '/orders', body, t('Sent'), ['SIMILAR']); if (r) { setTwin(null); setSent(r.order); } } catch (e: any) { setTwin({ body, message: e.message, similar: e.extra.similar }); } };
  const move = (by: number) => setQty(String(Math.max(step, Math.round((n + by) * 1000) / 1000)));
  if (!sites.length) return <><Head stone="band" title={money ? 'New order' : t('Get material')} /><main className="main phone"><div className="card pad stack"><h2>{u.role === 'owner' ? 'Add a site first' : 'You are not on a site yet'}</h2>{u.role === 'owner' ? <Link className="btn tall" href="/app/projects/new">Add site</Link> : <p>Ask the owner to add you to one.</p>}</div></main></>;
  if (sent) return <><Head stone="band" title={t('Sent')} /><main className="main phone"><div className="card"><div className="turq strip" /><div className="pad stack"><h2>{sent.item}, <bdi>{num(sent.qty)} {sent.unit}</bdi></h2><Link className="btn" href={`/app/orders/${sent.id}`}>{money ? 'Open order' : t('Orders')}</Link><button className="btn line" onClick={() => setSent(null)}>{money ? 'New order' : t('Get material')}</button></div></div></main></>;
  return <><Head stone="band" title={money ? 'New order' : t('Get material')} /><main className="main phone"><form className="stack" style={{ gap: 24 }} onSubmit={async (e) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), rate = Number(f.get('rate')) || undefined;
    await save({ project: f.get('project'), item: other ? f.get('item') : ITEMS[i][0], unit, qty: n, neededBy: f.get('neededBy') || undefined, note: f.get('note') || '', category: f.get('category') || 'materials', ...(rate && f.get('supplierName') ? { rate, supplierName: f.get('supplierName') } : {}) });
  }}>
    <div className="tiles" role="group" aria-label={t('Material')}>{[...ITEMS, ['Other', '', 1, 'marble', 1] as any].map((x, k) => <button type="button" key={x[0]} className="card tile" aria-pressed={i === k} onClick={() => { setI(k); setQty(String(x[2])); }}><span className={x[3]} /><span>{t(x[0])}</span></button>)}</div>
    {other && <div className="two"><Field label={t('Material')}><input name="item" data-check="words" required maxLength={120} dir="auto" /></Field><Field label={t('Unit')}><select name="unit" required value={unitName} onChange={(e) => { setUnit(e.target.value); setQty(cleanNum(qty)); }}><option value="">{t('Choose')}</option>{UNITS.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select></Field></div>}
    <div className="field"><span id="qty">{t('How much?')}{!other && ` (${t(ITEMS[i][1])})`}</span><div className="card stepper" dir="ltr"><button type="button" aria-label="Less" onClick={() => move(-step)}>−</button><input aria-labelledby="qty" inputMode="decimal" value={qty} onChange={(e) => setQty(cleanNum(e.target.value))} required /><button type="button" aria-label="More" onClick={() => move(step)}>+</button></div>{half && <p className="error" role="alert">{t('Use a whole number')}</p>}</div>
    <Field label={t('Site')}><select name="project" required>{sites.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
    <Field label={t('When?')}><input name="neededBy" type="date" min={todayISO()} max={todayISO(1500)} defaultValue={todayISO(3)} /></Field>
    {money && <><SupplierPick /><Field label="Price for one, Rs"><input name="rate" type="number" inputMode="decimal" min="0.01" step="0.01" required /></Field><Field label="Type"><select name="category"><option value="materials">Materials</option><option value="equipment">Equipment</option></select></Field></>}
    <button className="btn tall" disabled={busy || !sites.length || !(n > 0) || half}>{t('Send')}</button></form></main><Sheet open={!!twin} onClose={() => setTwin(null)} title="Same supplier?">{twin && <Twin t={twin} busy={busy} go={(x) => save({ ...twin.body, ...x })} />}</Sheet></>;
}
