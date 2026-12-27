'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useData, useSend } from '@/lib/store';
import { WEATHER, cap } from '@/lib/format';
import { useWords } from '@/lib/words';
import { AddPhotos, Field, Head, Wait } from '@/components/ui';
export default function Log() {
  const { t, ur } = useWords(), router = useRouter(), { data: d, error } = useData('/projects'), { send, busy } = useSend(), [photos, setPhotos] = useState<string[]>([]), [q, setQ] = useState({ problem: false, project: '' }), [site, setSite] = useState('');
  useEffect(() => { const s = new URLSearchParams(location.search); setQ({ problem: s.has('problem'), project: s.get('project') || '' }); setSite(s.get('project') || ''); }, []);
  if (!d) return <Wait error={error} />;
  const sites = d.projects.filter((p: any) => p.status === 'active');
  return <><Head stone="band" title={t(q.problem ? 'Report a problem' : "Today's log")} /><main className="main phone"><form className="stack" style={{ gap: 22 }} onSubmit={async (e) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), id = site || sites[0]?.id, w = f.get('workers');
    if (await send('POST', `/projects/${id}/logs`, { kind: q.problem ? 'problem' : 'log', note: f.get('note'), workers: w ? Number(w) : undefined, weather: f.get('weather') || undefined, photos }, t('Saved'))) router.push(q.project ? `/app/projects/${q.project}` : '/app');
  }}><Field label={t('Site')}><select value={site || sites[0]?.id} onChange={(e) => setSite(e.target.value)}>{sites.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label={t(q.problem ? 'What is wrong?' : 'What was done?')}><textarea data-check="words" name="note" required maxLength={2000} dir="auto" /></Field>
    {!q.problem && <div className="two"><Field label={t('Workers')}><input name="workers" type="number" inputMode="numeric" min="0" max="100000" step="1" /></Field><Field label={t('Weather')}><select name="weather" defaultValue="clear">{['clear', 'hot', 'rain', 'fog', 'wind'].map((w) => <option key={w} value={w}>{WEATHER[w]} {ur ? t(w) : cap(w)}</option>)}</select></Field></div>}
    <AddPhotos ids={photos} set={setPhotos} /><button className="btn tall" disabled={busy || !sites.length}>{t('Send')}</button></form></main></>;
}
