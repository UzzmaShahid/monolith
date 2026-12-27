'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { call, unread, useApp, useData } from '@/lib/store';
import { when } from '@/lib/format';
import { Empty, Head, Wait } from '@/components/ui';
export default function Notes() {
  const { data: d, error } = useData('/me/notes'), dispatch = useDispatch(), n = useApp((s) => s.unread);
  useEffect(() => { if (d && n) call('POST', '/me/notes/read').then(() => dispatch(unread(0))).catch(() => {}); }, [d, n, dispatch]);
  if (!d) return <Wait error={error} />;
  return <><Head stone="band" title="News" /><main className="main"><ul className="stack" style={{ maxWidth: 760 }}>{d.notes.map((x: any) => <li key={x._id} className="card pad row between"><span className={x.read ? '' : 'strong'}>{x.link ? <Link href={x.link}>{x.text}</Link> : x.text}</span><span className="soft small">{when(x.createdAt)}</span></li>)}</ul>{!d.notes.length && <Empty>Nothing new.</Empty>}</main></>;
}
