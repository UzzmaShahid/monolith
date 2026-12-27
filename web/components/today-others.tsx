'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useData, useSend, useUser } from '@/lib/store';
import { day, ints, longDay, num, rs, when } from '@/lib/format';
import { useWords } from '@/lib/words';
import { AddPhotos, Empty, Field, Head, Photos, Wait } from './ui';
import { ClaimCard } from './decide';

export function TaskRow({ t: x, edit, locked }: { t: any; edit?: () => void; locked?: boolean }) {
  const { send, busy } = useSend(), { t } = useWords();
  const row = <label className="check" data-done={x.done} style={{ flex: 1, minWidth: 0 }}><input type="checkbox" checked={x.done} disabled={busy || locked} onChange={() => send('PATCH', `/tasks/${x.id}`, { done: !x.done })} /><span><span className="strong" dir="auto">{x.title}</span><br /><span className="soft small"><bdi>{[x.assignee, x.due && day(x.due), x.project?.name].filter(Boolean).join(', ')}</bdi></span></span></label>;
  return edit ? <div className="row" style={{ flexWrap: 'nowrap' }}>{row}<button className="link" onClick={edit} aria-label={`Change ${x.title}`}>Change</button></div> : row;
}
export function EngineerHome() {
  const { data: d, error } = useData('/today'), { t } = useWords();
  if (!d) return <Wait error={error} />;
  const tiles: [string, string, string][] = [['/app/log', 'lapis', "Today's log"], ['/app/orders/new', 'turq', 'Get material'], ['/app/log?problem', 'rhodo', 'Report a problem'], ['/app/orders', 'pyrite', 'Orders']];
  return <><Head stone="band" title={<bdi>{d.projects.length === 1 ? d.projects[0].name : new Date().toLocaleDateString('en-GB', { weekday: 'long' })}</bdi>} sub={<bdi>{new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</bdi>} />
    <main className="main">
      {!d.projects.length && <Empty>You are not on a site yet. Ask your manager to add you.</Empty>}
      <div className="cols">
        <div className="stack">{d.arriving.map((o: any) => <Link key={o.id} href={`/app/orders/${o.id}`} className="btn gold lift" style={{ minHeight: 76, justifyContent: 'flex-start', textAlign: 'start' }}><span><span style={{ fontSize: 21, fontWeight: 800 }}>{o.item} {t('is here') === 'is here' ? 'here?' : t('is here')}</span><br /><span style={{ fontWeight: 500 }}>{t('Count it')}, <bdi>{num(Math.round((o.approvedQty - o.countedQty) * 1000) / 1000)} {o.unit}</bdi></span></span></Link>)}
          <div className="tiles">{tiles.map(([h, c, l]) => <Link key={h} href={h} className="card tile lift"><span className={c} /><span>{t(l)}</span></Link>)}</div></div>
        <div className="stack" style={{ gap: 24 }}>
          <section className="card pad"><h2 style={{ marginBottom: 8 }}>{t('Your tasks')}</h2>{d.tasks.length ? d.tasks.map((x: any) => <TaskRow key={x.id} t={x} />) : <p className="soft">{t('No tasks')}</p>}</section>
          {d.projects.length > 0 && <section className="card pad"><h2 style={{ marginBottom: 8 }}>{t('Your sites')}</h2><ul className="list">{d.projects.map((p: any) => <li key={p.id} className="row between"><Link href={`/app/projects/${p.id}`} className="strong">{p.name}</Link><span className="soft"><bdi>{p.done}%</bdi></span></li>)}</ul></section>}
        </div>
      </div>
    </main></>;
}
export function SubHome() {
  const u = useUser(), { data: d, error } = useData('/today'), { send, busy } = useSend(), [photos, setPhotos] = useState<string[]>([]), [key, setKey] = useState(0);
  if (!d) return <Wait error={error} />;
  const open = d.contracts.filter((c: any) => c.open);
  return <><Head title={u.name} sub="Ask to be paid for finished work" /><main className="main cols" style={{ flexDirection: 'row' }}>
    <div className="stack" style={{ gap: 24 }}>{d.contracts.map((c: any) => <section key={c.project.id} className="card"><div className="bar" style={{ borderRadius: 0, background: '#dfe1e9' }}><div className="turq" style={{ width: `${(c.paid / c.amount) * 100}%` }} /></div><div className="pad stack tight"><h2>{c.project.name}</h2><p className="soft">{c.title}</p><div className="row between"><span>Agreed price</span><b>{rs(c.amount)}</b></div><div className="row between"><span>Paid</span><b>{rs(c.paid)}</b></div><div className="row between"><span>You can still claim</span><b>{rs(c.left)}</b></div></div></section>)}
    {!open.length ? <Empty>The owner has to set your agreed price first. Then you can send claims here.</Empty> : <form key={key} className="card pad stack" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); if (await send('POST', '/claims', { project: f.get('project'), title: f.get('title'), amount: ints(f.get('amount')), photos }, 'Sent')) { setPhotos([]); setKey(key + 1); } }}><h2>New claim</h2>
      <Field label="Site"><select name="project" required>{open.map((c: any) => <option key={c.project.id} value={c.project.id}>{c.project.name}</option>)}</select></Field><Field label="Work done"><input name="title" data-check="words" required maxLength={200} /></Field><Field label="Amount, Rs"><input name="amount" type="number" inputMode="numeric" min="1" step="1" required /></Field><AddPhotos ids={photos} set={setPhotos} /><button className="btn tall" disabled={busy}>Send claim</button></form>}</div>
    <section className="stack"><h2>Your claims</h2>{d.claims.map((c: any) => <ClaimCard key={c.id} c={c} />)}{!d.claims.length && <Empty>No claims yet.</Empty>}</section></main></>;
}
export function ClientHome() {
  const { data: d, error } = useData('/today');
  if (!d) return <Wait error={error} />;
  const p = d.projects[0];
  return <><Head title={p ? p.name : 'Welcome'} sub={p?.handover ? `Handover ${longDay(p.handover)}` : undefined} /><main className="main"><div className="cols">
    <div className="stack" style={{ gap: 32 }}>{d.projects.map((x: any) => <section key={x.id} className="stack"><h2>{d.projects.length > 1 ? x.name : `${x.done}% done`}</h2><ul className="stack tight">{[...x.stages].reverse().map((s: any) => <li key={s._id} className={`floor ${s.status === 'done' ? 'turq' : s.status === 'doing' ? 'lapis' : 'plain'}`} style={{ margin: 0 }}><span>{s.name}</span><span>{s.status === 'done' ? 'Done' : s.status === 'doing' ? 'In progress' : 'Not started'}</span></li>)}</ul><Documents id={x.id} /></section>)}{!p && <Empty>Your building will show here soon.</Empty>}</div>
    <section className="stack"><h2>News</h2>{d.updates.map((x: any) => <article key={x.id} className="card pad stack">{d.projects.length > 1 && <h3>{x.project?.name}</h3>}<p className="break" style={{ fontSize: 19 }}>{x.text}</p><Photos ids={x.photos} /><p className="soft small">{x.by}, {when(x.at)}</p></article>)}{!d.updates.length && <Empty>No news yet.</Empty>}</section></div></main></>;
}
function Documents({ id }: { id: string }) {
  const { data } = useData(`/projects/${id}`), docs = data?.project.documents || [];
  return docs.length ? <div className="card pad"><h3>Documents</h3><ul className="list">{docs.map((x: any) => <li key={x.id}><a className="strong" href={`/api/files/${x.file}`} target="_blank" rel="noreferrer">{x.name}</a></li>)}</ul></div> : null;
}