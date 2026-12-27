'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { call } from '@/lib/store';
import { STATUS, CATS, cap } from '@/lib/format';
import { useWords } from '@/lib/words';

export const Head = ({ title, sub, children, stone = 'rock' }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; stone?: string }) => (
  <header className={`${stone} head`}><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="row">{children}</div>}</header>
);
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="field"><span>{label}</span>{children}{hint && <small className="soft small">{hint}</small>}</label>;
export function Status({ s, label }: { s: string; label?: string }) { const { t } = useWords(); const [word, tone] = STATUS[s] || [s, ''], text = label || word; return <span className={`chip ${tone}`}>{t(text)}</span>; }
export const Legend = () => <div className="row small" style={{ gap: '8px 24px' }}>{CATS.map((c) => <span key={c} className="row tight"><span className={`sw ${c}`} />{cap(c)}</span>)}</div>;
export const Wait = ({ error }: { error?: string }) => <div className="main">{error ? <p className="error" role="alert">{error}</p> : <p role="status">Loading</p>}</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="card pad soft">{children}</div>;

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), now = useRef(open);
  now.current = open; // when one window makes room for the next, the old one must not close the new one
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} aria-label={title} onClose={() => { if (now.current) onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>{open && <div className="pad stack" style={{ gap: 18 }}><div className="row between"><h2>{title}</h2><button className="link" type="button" onClick={onClose}>Close</button></div>{children}</div>}</dialog>;
}

/* Phone photos are large. Make them smaller before sending, so they work on a weak site connection. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size < 400_000) return file;
  try {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || file), 'image/jpeg', 0.82));
  } catch { return file; }
}
export async function uploadFile(file: File) {
  const f = new FormData(); const b = await shrink(file); f.append('file', b, b === file ? file.name : file.name.replace(/\.\w+$/, '') + '.jpg');
  return (await call('POST', '/files', f)).file as { id: string; name: string };
}
export function AddPhotos({ ids, set, label = 'Add photo' }: { ids: string[]; set: (f: (x: string[]) => string[]) => void; label?: string }) {
  const { t } = useWords();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <div className="stack tight"><div className="photos">
    {ids.map((id) => <button type="button" key={id} aria-label="Remove photo" title="Remove photo" onClick={() => set((x) => x.filter((i) => i !== id))} style={{ padding: 0, border: 0, background: 'none' }}><img src={`/api/files/${id}`} alt="" /></button>)}
    <label className="addphoto">{busy ? t('Uploading') : t(label)}<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={async (e) => {
      const files = [...(e.target.files || [])]; e.target.value = ''; setBusy(true); setError('');
      try { for (const f of files) { const r = await uploadFile(f); set((x) => [...x, r.id]); } } catch (err: any) { setError(err.message); } finally { setBusy(false); }
    }} /></label>
  </div>{error && <p className="error" role="alert">{error}</p>}</div>;
}
export const Photos = ({ ids }: { ids?: string[] }) => (ids?.length ? <div className="photos">{ids.map((id, i) => <a key={id} href={`/api/files/${id}`} target="_blank" rel="noreferrer"><img src={`/api/files/${id}`} alt={`Photo ${i + 1}`} loading="lazy" /></a>)}</div> : null);

/* Money as layers of stone. The empty part on top is what is left. */
export function Core({ budget, height }: { budget: any; height: number }) {
  const k = budget.total.budget ? height / Math.max(budget.total.budget, budget.total.spent + budget.total.promised) : 0;
  let first = true;
  return <span className="core cut" style={{ height }} aria-hidden="true">{CATS.map((c, i) => {
    const v = (budget.lines[c].spent + budget.lines[c].promised) * k; if (v < 1) return null;
    const base = first; first = false;
    return <span key={c} className={`${c}${base ? '' : ' jag'}`} style={{ height: v + (base ? 0 : 9), marginBottom: base ? 0 : -9, zIndex: 9 - i }} />;
  })}</span>;
}
