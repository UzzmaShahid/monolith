'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useData, useUser } from '@/lib/store';
import { num, orderLabel, rs, when } from '@/lib/format';
import { useWords } from '@/lib/words';
import { Empty, Head, Status, Wait } from '@/components/ui';
const views: [string, string][] = [['open', 'Open'], ['decide', 'To decide'], ['arriving', 'On the way'], ['held', 'On hold'], ['done', 'Finished'], ['', 'All']], site: [string, string][] = [['open', 'Open'], ['done', 'Finished']];
export default function Orders() {
  const u = useUser(), { t } = useWords(), money = u.role !== 'engineer', [show, setShow] = useState('open'), [page, setPage] = useState(1), [project, setProject] = useState<string | null>(null);
  useEffect(() => { setProject(new URLSearchParams(location.search).get('project') || ''); }, []);
  const { data: sites } = useData('/projects'), { data: d, error } = useData(project === null ? null : `/orders?show=${show}&page=${page}${project ? `&project=${project}` : ''}`);
  return <><Head stone="band" title={t('Orders')}><Link className="btn gold" href="/app/orders/new">{money ? 'New order' : t('Get material')}</Link></Head><main className="main" style={{ gap: 24 }}>
    <div className="row between"><div className="tabs" role="group" aria-label="Show">{(money ? views : site).map(([v, l]) => <button key={v} aria-pressed={show === v} onClick={() => { setShow(v); setPage(1); }}>{t(l)}</button>)}</div>{sites?.projects.length > 1 && <label className="field" style={{ minWidth: 200 }}><select aria-label="Site" value={project || ''} onChange={(e) => { setProject(e.target.value); setPage(1); }}><option value="">All sites</option>{sites.projects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}</div>
    {!d ? <Wait error={error} /> : <><ul className="stack">{d.orders.map((o: any) => <li key={o.id}><Link href={`/app/orders/${o.id}`} className="card pad lift row between"><span style={{ minWidth: 0 }}><span className="t19">{o.item}, <bdi>{num(o.approvedQty)} {o.unit}</bdi></span><br /><span className="soft"><bdi>{o.number}, {o.project.name}, {when(o.createdAt)}</bdi></span></span><span className="row">{o.amount > 0 && <span className="strong">{rs(o.status === 'paid' ? o.paidAmount : o.amount)}</span>}<Status s={o.status} label={orderLabel(o, money)} /></span></Link></li>)}</ul>{!d.orders.length && <Empty>{t('No orders')}</Empty>}
      {(page > 1 || d.more) && <div className="row"><button className="btn line" disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</button><button className="btn line" disabled={!d.more} onClick={() => setPage(page + 1)}>Older</button></div>}</>}
  </main></>;
}
