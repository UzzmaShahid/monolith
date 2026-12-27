'use client';
import Link from 'next/link';
import { useData, useUser } from '@/lib/store';
import { rsM } from '@/lib/format';
import { Empty, Head, Wait } from '@/components/ui';
export default function Sites() {
  const u = useUser(), { data: d, error } = useData('/projects');
  if (!d) return <Wait error={error} />;
  return <><Head title="Sites">{u.role === 'owner' && <Link className="btn gold" href="/app/projects/new">New site</Link>}</Head><main className="main"><div className="grid">{d.projects.map((p: any) => <Link key={p.id} href={`/app/projects/${p.id}`} className="card lift"><div className={`strip ${p.status === 'finished' ? 'turq' : 'lapis'}`} /><div className="pad"><h2>{p.name}</h2><p className="soft">{p.location}</p><p className="strong" style={{ marginTop: 10 }}>{p.status === 'finished' ? 'Finished' : `${p.done}% built`}{p.budget && <span className={p.budget.total.used >= 90 ? 'bad' : ''}>, {p.budget.total.used}% spent</span>}</p>{p.budget && <p>{rsM(p.budget.total.left)} left</p>}</div></Link>)}</div>{!d.projects.length && <Empty>No sites yet.</Empty>}</main></>;
}
