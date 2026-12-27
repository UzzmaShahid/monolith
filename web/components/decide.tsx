'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useData, useSend, useUser } from '@/lib/store';
import { daysAgo, num, orderLabel, rs, when } from '@/lib/format';
import { Field, Sheet, Status } from './ui';

export function Warnings({ list }: { list: any[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!list?.length) return null;
  const w = list.find((x) => x.key === open);
  return <div className="stack tight"><div className="row tight">{list.map((x) => <button key={x.key} type="button" className={`chip ${x.level}`} aria-expanded={open === x.key} onClick={() => setOpen(open === x.key ? null : x.key)}>{x.tag}</button>)}</div>{w && <p>{w.text}</p>}</div>;
}

/* When it was asked, and a reminder if it has been waiting. */
export const Since = ({ at }: { at: string }) => <span className="soft small">{when(at)}{daysAgo(at) >= 2 && <b className="bad">, waiting {daysAgo(at)} days</b>}</span>;
/* "Ravi Brick" or "Ravi Bricks"? */
export const Twin = ({ t, go, busy }: { t: any; go: (change: any) => void; busy: boolean }) => <><p>{t.message}</p><button type="button" className="btn tall" disabled={busy} onClick={() => go({ supplierName: t.similar })}>Yes, use {t.similar}</button><button type="button" className="btn line tall" disabled={busy} onClick={() => go({ newSupplier: true })}>No, it is a new supplier</button></>;
export function SupplierPick({ value }: { value?: string }) {
  const { data } = useData('/suppliers');
  return <Field label="Supplier"><input name="supplierName" data-check="words" list="suppliers" required maxLength={120} defaultValue={value} autoComplete="off" /><datalist id="suppliers">{data?.suppliers.map((s: any) => <option key={s.id} value={s.name}>{s.short ? `Wrong bill ${s.short} of ${s.bills} times` : ''}</option>)}</datalist></Field>;
}

/* The buttons for whatever this order needs next, for the person looking at it. */
export function OrderActions({ o, page }: { o: any; page?: boolean }) {
  const u = useUser(), { send, busy } = useSend(), [sheet, setSheet] = useState(''), [over, setOver] = useState(''), [twin, setTwin] = useState<any>(null);
  const url = `/orders/${o.id}`;
  const approve = async (evenIfOver = false) => { try { if (await send('POST', url + '/approve', { evenIfOver }, 'Approved', ['OVER_BUDGET'])) setSheet(''); } catch (e: any) { setOver(e.message); setSheet('over'); } };
  const price = async (body: any) => { try { if (await send('POST', url + '/check', body, 'Price saved', ['SIMILAR'])) setSheet(''); } catch (e: any) { setTwin({ body, message: e.message, similar: e.extra.similar }); setSheet('twin'); } };
  const check = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); price({ rate: Number(f.get('rate')), supplierName: f.get('supplierName') }); };
  const canCheck = o.status === 'requested', canApprove = o.status === 'checked' && u.role === 'owner';
  const reprice = page && o.status === 'checked' && o.can?.reprice;
  if (!canCheck && !canApprove && !reprice) return null;
  return <><div className="row">
    {canCheck && <button className="btn" onClick={() => setSheet('check')}>Add price</button>}
    {canApprove && <button className="btn" disabled={busy} onClick={() => approve()}>Approve</button>}
    {reprice && <button className="btn line" onClick={() => setSheet('check')}>Change price</button>}
    {(canCheck || canApprove) && <button className="btn line" disabled={busy} onClick={() => setSheet('reject')}>Reject</button>}</div>
    <Sheet open={sheet === 'check'} onClose={() => setSheet('')} title={`${o.item}, ${num(o.qty)} ${o.unit}`}><form className="stack" onSubmit={check}><SupplierPick value={o.supplier?.name} /><Field label={`Price for one (${o.unit}), Rs`}><input name="rate" defaultValue={o.rate} type="number" inputMode="decimal" min="0.01" step="0.01" required /></Field><button className="btn tall" disabled={busy}>Save price</button></form></Sheet>
    <Sheet open={sheet === 'twin' && !!twin} onClose={() => setSheet('')} title="Same supplier?">{twin && <Twin t={twin} busy={busy} go={(x) => price({ ...twin.body, ...x })} />}</Sheet>
    <Sheet open={sheet === 'over'} onClose={() => setSheet('')} title="Over budget"><p>{over}</p><button className="btn tall" disabled={busy} onClick={() => approve(true)}>Approve anyway</button></Sheet>
    <Sheet open={sheet === 'reject'} onClose={() => setSheet('')} title="Reject this order"><form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await send('POST', url + '/reject', { reason: new FormData(e.currentTarget).get('reason') }, 'Rejected')) setSheet(''); }}><Field label="Why? (optional)"><input name="reason" maxLength={300} /></Field><button className="btn tall" disabled={busy}>Reject</button></form></Sheet></>;
}
export function OrderCard({ o }: { o: any }) {
  return <article className="card pad stack"><div className="row between end"><div><h3 className="t19"><Link href={`/app/orders/${o.id}`} style={{ textDecoration: 'none' }}>{o.item}, {num(o.qty)} {o.unit}</Link></h3><p className="soft">{o.project.name}{o.supplier ? `, ${o.supplier.name}` : ''}</p><Since at={o.createdAt} /></div>{o.amount ? <span className="big">{rs(o.amount)}</span> : <Status s={o.status} label={orderLabel(o, true)} />}</div><Warnings list={o.warnings} /><OrderActions o={o} /></article>;
}

/* Wages and other costs a manager asked for. */
export function CostCard({ e }: { e: any }) {
  const { send, busy } = useSend(), [over, setOver] = useState('');
  const go = async (step: string, done: string, evenIfOver = false) => { try { if (await send('POST', `/expenses/${e.id}/${step}`, { evenIfOver }, done, ['OVER_BUDGET'])) setOver(''); } catch (x: any) { setOver(x.message); } };
  return <article className="card pad stack"><div className="row between end"><div><h3 className="t19">{e.title}</h3><p className="soft">{e.project?.name}, {e.by}</p><Since at={e.at} /></div><span className="big">{rs(e.amount)}</span></div><div className="row"><button className="btn" disabled={busy} onClick={() => go('approve', 'Approved')}>Approve</button><button className="btn line" disabled={busy} onClick={() => go('reject', 'Rejected')}>Reject</button></div>
    <Sheet open={!!over} onClose={() => setOver('')} title="Over budget"><p>{over}</p><button className="btn tall" disabled={busy} onClick={() => go('approve', 'Approved', true)}>Approve anyway</button></Sheet></article>;
}

export function ClaimCard({ c }: { c: any }) {
  const u = useUser(), { send, busy } = useSend(), [sheet, setSheet] = useState(''), [over, setOver] = useState('');
  const go = async (step: string, done: string, body = {}) => { try { if (await send('POST', `/claims/${c.id}/${step}`, body, done, ['OVER_BUDGET'])) setSheet(''); } catch (e: any) { setOver(e.message); setSheet('over'); } };
  const own = u.role === 'owner', office = own || u.role === 'manager';
  return <article className="card pad stack"><div className="row between end"><div><h3 className="t19">{c.title}</h3><p className="soft">{c.project?.name}, {c.by}</p>{['paid', 'rejected'].includes(c.status) || !office ? <span className="soft small">{when(c.at)}</span> : <Since at={c.at} />}</div><span className="big">{rs(c.amount)}</span></div>
    {c.photos?.length > 0 && <div className="photos">{c.photos.map((p: string) => <a key={p} href={`/api/files/${p}`} target="_blank" rel="noreferrer"><img src={`/api/files/${p}`} alt="Finished work" /></a>)}</div>}
    <div className="row"><Status s={c.status} label={c.status === 'approved' ? (own ? 'Ready to pay' : 'Approved') : undefined} />{c.reason && <span>{c.reason}</span>}
      {c.waitingFor && own && <span className="soft">Waiting for {c.waitingFor} to check</span>}
      {office && c.status === 'submitted' && !(own && c.waitingFor) && <button className="btn" disabled={busy} onClick={() => go('check', 'Checked')}>Work is done</button>}
      {own && c.status === 'checked' && <button className="btn" disabled={busy} onClick={() => go('approve', 'Approved')}>Approve</button>}
      {own && c.status === 'approved' && <button className="btn" disabled={busy} onClick={() => go('pay', 'Paid')}>Mark as paid</button>}
      {(own ? ['submitted', 'checked'] : office ? ['submitted'] : []).includes(c.status) && <button className="btn line" onClick={() => setSheet('reject')}>Reject</button>}</div>
    <Sheet open={sheet === 'over'} onClose={() => setSheet('')} title="Over budget"><p>{over}</p><button className="btn tall" disabled={busy} onClick={() => go('approve', 'Approved', { evenIfOver: true })}>Approve anyway</button></Sheet>
    <Sheet open={sheet === 'reject'} onClose={() => setSheet('')} title="Reject this claim"><form className="stack" onSubmit={(e) => { e.preventDefault(); go('reject', 'Rejected', { reason: new FormData(e.currentTarget).get('reason') }); }}><Field label="Why?"><input name="reason" data-check="says" maxLength={300} required /></Field><button className="btn tall" disabled={busy}>Reject</button></form></Sheet>
  </article>;
}
