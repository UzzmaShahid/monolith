'use client';
import Link from 'next/link';
import { useState } from 'react';
import { call, useData } from '@/lib/store';
import { num, whenFull } from '@/lib/format';
import { Empty, Head, Wait } from '@/components/ui';
export default function History() {
  const [project, setProject] = useState(''), [person, setPerson] = useState(''), filter = `${project && `&project=${project}`}${person && `&person=${person}`}`;
  const { data: d, error } = useData(`/history?all${filter}`), { data: sites } = useData('/projects'), { data: team } = useData('/team');
  const [older, setOlder] = useState<{ events: any[]; more: boolean } | null>(null), [r, setR] = useState<any>(null), [busy, setBusy] = useState(false);
  const first = d?.events.at(-1)?.seq ?? 0, events = d ? [...d.events, ...(older?.events || []).filter((e) => e.seq < first)] : [], more = older ? older.more : d?.more;
  return <><Head title="History" sub="Every step is sealed. Nobody can quietly change it."><button className="btn gold" disabled={busy} onClick={async () => { setBusy(true); try { setR(await call('GET', '/history/verify')); } catch (e: any) { setR({ fail: e.message }); } setBusy(false); }}>Check the seal</button></Head><main className="main"><div aria-live="polite">{r && <section className="card" style={{ maxWidth: 560 }}><div className={`strip ${r.ok ? 'turq' : 'rhodo'}`} /><div className="pad"><h2>{r.fail || (r.ok ? 'Nothing was changed' : `Record ${num(r.brokenAt)} was changed`)}</h2>{!r.fail && <p>{r.ok ? `${num(r.checked)} records checked` : 'Someone edited or removed it in the database.'}</p>}</div></section>}</div>
    <div className="row"><label className="field"><select aria-label="Site" value={project} onChange={(e) => { setProject(e.target.value); setOlder(null); }}><option value="">All sites</option>{sites?.projects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="field"><select aria-label="Person" value={person} onChange={(e) => { setPerson(e.target.value); setOlder(null); }}><option value="">All people</option>{team?.people.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
    {!d ? <Wait error={error} /> : <ol className="list" style={{ maxWidth: 900 }}>{events.map((e) => <li key={e.id} style={{ display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: 12 }}><span className="soft small">{whenFull(e.at)}</span><span className="break">{e.link ? <Link href={e.link}>{e.text}</Link> : e.text}<br /><span className="soft small">{e.who}</span></span></li>)}</ol>}{d && !events.length && <Empty>Nothing here.</Empty>}{more && <button className="btn line" style={{ alignSelf: 'flex-start' }} onClick={async () => { const x = await call('GET', `/history?before=${events.at(-1).seq}${filter}`); setOlder({ events: [...(older?.events || []), ...x.events], more: x.more }); }}>Older</button>}</main></>;
}
