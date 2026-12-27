'use client';
import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { loadSession, useData, useSend, useUser } from '@/lib/store';
import { cap, longDay, rs, when } from '@/lib/format';
import { Head, Sheet, Wait } from '@/components/ui';
const stones: any = { site: 'turq', firm: 'lapis', group: 'pyrite' };
export default function Billing() {
  const u = useUser(), dispatch = useDispatch<any>(), { data: d, error } = useData(u.role === 'owner' ? '/billing' : null), { send, busy } = useSend(), [plan, setPlan] = useState<any>(null);
  if (u.role !== 'owner') return <Wait error="Only the owner can open this page." />;
  if (!d) return <Wait error={error} />;
  const cur = d.plans.find((p: any) => p.current), gb = d.usage.storageBytes / 1024 ** 3;
  const bars: [string, number, number | null, string, string][] = [['Projects', d.usage.projects, cur.projects, 'lapis', ''], ['Staff', d.usage.staff, cur.staff, 'rhodo', ''], ['Storage', gb, cur.storageGb, 'turq', ' GB']];
  const state = { trialing: `Free until ${longDay(d.trialEndsAt)}`, active: d.periodEnd && `${d.cancelAtPeriodEnd ? 'Ends' : 'Renews'} ${longDay(d.periodEnd)}`, past_due: 'The last payment failed', suspended: 'Paused. Pay to continue.', cancelled: 'Ended. Choose a plan to continue.' }[d.status as string];
  const pay = async (token: string) => { if (await send('POST', '/billing/plan', { plan: plan.id, token }, `${plan.name} plan is on`)) { setPlan(null); dispatch(loadSession()); } };
  return <><Head title={`${cur.name} plan, ${rs(cur.price)}`} sub={state} /><main className="main"><div className="cols"><section className="stack" style={{ gap: 22 }}><h2>Used</h2>{bars.map(([n, v, max, c, unit]) => <div key={n}><div className="row between" style={{ marginBottom: 8 }}><b>{n}</b><span>{unit ? (v < 0.1 ? 'under 0.1' : v.toFixed(1)) : v}{max ? ` of ${max}${unit}` : ', no limit'}</span></div><div className="bar"><div className={c} style={{ width: max ? `${Math.min(100, (v / max) * 100)}%` : '8%' }} /></div></div>)}</section>
    <section className="card pad"><h2>Change plan</h2><ul className="list">{d.plans.map((p: any) => { const mine = p.current && d.status === 'active'; return <li key={p.id} className="row between"><span className="row"><span className={stones[p.id]} style={{ width: 48, height: 48, borderRadius: 4 }} /><span><span className="t19">{p.name}</span><br />{rs(p.price)} a month{!p.fits && <><br /><span className="bad strong">Too small for you</span></>}</span></span>{mine ? <b>Your plan</b> : p.fits && <button className="btn" onClick={() => setPlan(p)}>{p.current ? 'Pay' : `Switch to ${p.name}`}</button>}</li>; })}</ul>{d.status === 'active' && <button className="link" disabled={busy} onClick={() => send('POST', '/billing/cancel', { cancel: !d.cancelAtPeriodEnd }, d.cancelAtPeriodEnd ? 'Your plan stays on' : 'Cancelled')}>{d.cancelAtPeriodEnd ? 'Keep my plan' : 'Cancel plan'}</button>}</section></div>
    <section className="card pad"><h2>Payments</h2><div className="scroll"><table className="table"><thead><tr><th>Number</th><th>Date</th><th>Plan</th><th className="n">Amount</th><th>Status</th></tr></thead><tbody>{d.invoices.map((i: any) => <tr key={i.id}><th scope="row">{i.number}</th><td>{when(i.at)}</td><td>{i.plan}</td><td className="n">{rs(i.amount)}</td><td className={i.status === 'failed' ? 'bad strong' : ''}>{cap(i.status)}</td></tr>)}{!d.invoices.length && <tr><td colSpan={5}>No payments yet.</td></tr>}</tbody></table></div></section></main>
    <Sheet open={!!plan} onClose={() => setPlan(null)} title={plan ? `${plan.name}, ${rs(plan.price)} a month` : ''}><p className="chip look" style={{ padding: 14 }}>Test mode. No real card, no real money.</p><button className="btn tall" disabled={busy} onClick={() => pay('test_ok')}>Pay with test card</button><button className="btn line tall" disabled={busy} onClick={() => pay('test_declined')}>Try a card that fails</button></Sheet></>;
}
