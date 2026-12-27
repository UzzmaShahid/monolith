'use client';
import { useData } from '@/lib/store';
import { Empty, Head, Wait } from '@/components/ui';
import { ClaimCard } from '@/components/decide';
export default function Claims() {
  const { data: d, error } = useData('/claims'); if (!d) return <Wait error={error} />;
  const open = d.claims.filter((c: any) => !['paid', 'rejected'].includes(c.status)), done = d.claims.filter((c: any) => ['paid', 'rejected'].includes(c.status));
  return <><Head stone="band" title="Claims" sub="Subcontractors asking to be paid" /><main className="main"><div className="cols"><section className="stack"><h2>Open</h2>{open.map((c: any) => <ClaimCard key={c.id} c={c} />)}{!open.length && <Empty>No open claims.</Empty>}</section><section className="stack"><h2>Finished</h2>{done.map((c: any) => <ClaimCard key={c.id} c={c} />)}{!done.length && <Empty>Nothing yet.</Empty>}</section></div></main></>;
}
