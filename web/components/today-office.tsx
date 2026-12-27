'use client';
import Link from 'next/link';
import { useData, useUser } from '@/lib/store';
import { orderProblem, rs, rsM, when } from '@/lib/format';
import { Core, Empty, Legend, Wait } from './ui';
import { ClaimCard, CostCard, OrderCard } from './decide';
import { TaskRow } from './today-others';

export function OfficeToday() {
  const u = useUser(), { data: d, error } = useData('/today');
  if (!d) return <Wait error={error} />;
  const shown = d.projects.slice(0, 5), top = Math.max(...shown.map((p: any) => p.budget.total.budget), 1);
  const claims = d.claims.filter((c: any) => c.status !== 'approved'), toPay = d.claims.filter((c: any) => c.status === 'approved');
  // One list, newest first, whatever kind it is.
  const list = [...d.orders.map((o: any) => ({ at: o.createdAt, el: <OrderCard key={o.id} o={o} /> })), ...claims.map((c: any) => ({ at: c.at, el: <ClaimCard key={c.id} c={c} /> })), ...d.costs.map((e: any) => ({ at: e.at, el: <CostCard key={e.id} e={e} /> }))].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const n = list.length - claims.filter((c: any) => c.waitingFor && u.role === 'owner').length;
  if (!d.projects.length) return <><header className="rock head"><h1>Welcome, {u.name.split(' ')[0]}</h1></header><main className="main"><div className="card pad stack" style={{ maxWidth: 560 }}><h2>{u.role === 'owner' ? 'Add your first site' : 'No sites yet'}</h2>{u.role === 'owner' ? <Link className="btn tall" href="/app/projects/new">Add site</Link> : <p>The owner will add you to one.</p>}</div></main></>;
  return <>
    <div className="band" style={{ padding: '44px var(--pad) 0' }}><h1>{rsM(d.total.left)} left</h1><p style={{ fontSize: 20, fontWeight: 500, margin: '12px 0 40px' }}>{d.total.waiting ? `${rsM(d.total.left - d.total.waiting)} if you approve all` : 'Nothing waiting'}</p>
      <div className="cores" style={{ '--n': shown.length } as any}>{shown.map((p: any) => <Link key={p.id} href={`/app/projects/${p.id}`} aria-label={p.name} className="lift" style={{ display: 'block' }}><Core budget={p.budget} height={220} /></Link>)}</div></div>
    <main className="main" style={{ paddingTop: 20 }}>
      <div className="stack"><div className="cores" style={{ '--n': shown.length, alignItems: 'start' } as any}>{shown.map((p: any) => <Link key={p.id} href={`/app/projects/${p.id}`} style={{ textDecoration: 'none', minWidth: 0 }}><span className="t19" style={{ display: 'block', overflowWrap: 'anywhere' }}>{p.name}</span><span className={`strong ${p.budget.total.used >= 90 ? 'bad' : 'good'}`}>{p.budget.total.used}% spent</span></Link>)}</div><Legend /></div>
      <div className="cols"><section className="stack wider"><h2>{n ? `${n} to ${u.role === 'owner' ? 'approve' : 'check'}` : 'All done'}</h2>{list.map((x) => x.el)}{!list.length && <Empty>Nothing is waiting for you.</Empty>}</section>
        <div className="stack" style={{ gap: 32 }}>
          {d.problems.length > 0 && <section className="card"><div className="rhodo strip" /><div className="pad stack tight"><h2>{d.problems.length} {d.problems.length === 1 ? 'problem' : 'problems'} to solve</h2><ul className="list">{d.problems.slice(0, 4).map((x: any) => <li key={x.id}><Link href={`/app/projects/${x.project.id}#on-site`}><b>{x.project.name}:</b> <span dir="auto">{x.note.slice(0, 90)}</span></Link></li>)}</ul></div></section>}
          {d.tasks.length > 0 && <section className="card pad"><h2 style={{ marginBottom: 8 }}>Your tasks</h2>{d.tasks.map((x: any) => <TaskRow key={x.id} t={x} />)}</section>}
          {d.held.map((o: any) => <section key={o.id} className="card"><div className="rhodo strip" /><div className="pad stack"><h2>{orderProblem(o)}</h2><p>{o.item}, {o.project.name}</p><Link className="btn" style={{ alignSelf: 'flex-start' }} href={`/app/orders/${o.id}`}>Check it</Link></div></section>)}
          {d.ready.length + toPay.length > 0 && <section className="card pad"><h2 style={{ marginBottom: 8 }}>Ready to pay</h2><ul className="list">{d.ready.map((o: any) => <li key={o.id} className="row between"><Link href={`/app/orders/${o.id}`} className="strong">{o.item}</Link><span>{rs(o.match.payAmount)}</span></li>)}{toPay.map((c: any) => <li key={c.id} className="row between"><Link href="/app/claims" className="strong">{c.title}, {c.by}</Link><span>{rs(c.amount)}</span></li>)}</ul></section>}
          {d.saved > 0 && <section className="card"><div className="turq strip" style={{ height: 40 }} /><div className="pad"><p className="wide" style={{ fontSize: 28 }}>{rs(d.saved)}</p><p>Saved by counting</p></div></section>}
          <section><h2 style={{ marginBottom: 6 }}>Latest</h2><ul className="list">{d.latest.map((e: any) => <li key={e.id} style={{ display: 'grid', gridTemplateColumns: '80px minmax(0,1fr)', gap: 12 }}><span className="soft">{when(e.at)}</span><span>{e.link ? <Link href={e.link}>{e.text}</Link> : e.text}</span></li>)}</ul>{u.role === 'owner' && <Link className="link" href="/app/history">All history</Link>}</section>
        </div></div>
    </main></>;
}
