'use client';
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import { useCallback, useEffect, useState } from 'react';

export type User = { id: string; name: string; email: string; role: 'platform_admin' | 'owner' | 'manager' | 'engineer' | 'subcontractor' | 'client'; language: 'en' | 'ur'; company: null | { id: string; name: string; plan: string; status: string; trialEndsAt?: string; managerLimit: number } };
type Entry = { data?: any; error?: string; loading?: boolean };
export class Failed extends Error { constructor(public code: string, message: string, public extra: any = {}) { super(message); } }

// One place that talks to the API.
export async function call(method: string, url: string, body?: unknown) {
  let res: Response;
  try {
    const form = body instanceof FormData;
    res = await fetch('/api' + url, { method, headers: body && !form ? { 'content-type': 'application/json' } : undefined, body: form ? (body as FormData) : body ? JSON.stringify(body) : undefined });
  } catch { throw new Failed('OFFLINE', 'No connection. Check your internet.'); }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Failed(json?.error?.code || 'SERVER', json?.error?.message || 'Something went wrong. Try again.', json?.error);
  return json;
}

const slice = createSlice({
  name: 'app',
  initialState: { user: null as User | null, ready: false, unread: 0, cache: {} as Record<string, Entry>, toast: null as null | { text: string; fail?: boolean; id: number } },
  reducers: {
    session(s, a: PayloadAction<{ user: User | null; unread?: number }>) { if (s.user?.id !== a.payload.user?.id) s.cache = {}; s.user = a.payload.user; s.unread = a.payload.unread ?? s.unread; s.ready = true; },
    unread(s, a: PayloadAction<number>) { s.unread = a.payload; },
    entry(s, a: PayloadAction<{ url: string } & Entry>) { const { url, ...e } = a.payload; s.cache[url] = { ...s.cache[url], ...e }; },
    toast(s, a: PayloadAction<null | { text: string; fail?: boolean }>) { s.toast = a.payload && { ...a.payload, id: Date.now() }; },
  },
});
export const { session, unread, entry, toast } = slice.actions;
export const store = configureStore({ reducer: slice.reducer });
export type State = ReturnType<typeof store.getState>;
export const useApp = <T,>(f: (s: State) => T) => useSelector(f);
export const useUser = () => useApp((s) => s.user)!;

// Thunks
const watching = new Map<string, number>(); // addresses that are on screen now
export const load = (url: string) => async (dispatch: typeof store.dispatch) => {
  dispatch(entry({ url, loading: true }));
  try { dispatch(entry({ url, data: await call('GET', url), error: undefined, loading: false })); }
  catch (e: any) { if (e.code === 'LOGIN') dispatch(session({ user: null }));
    // Weak connection or a busy moment: keep what is on screen and try again shortly.
    if (['SLOW_DOWN', 'OFFLINE'].includes(e.code)) setTimeout(() => { if (watching.has(url)) dispatch(load(url) as any); }, 5000);
    dispatch(entry({ url, error: e.message, loading: false }));
  }
};
export const refresh = () => async (dispatch: any) => { await Promise.all([...watching.keys()].map((u) => dispatch(load(u)))); };
export const loadSession = () => async (dispatch: any) => {
  try { dispatch(session(await call('GET', '/me'))); } catch (e: any) { if (e.code === 'LOGIN') dispatch(session({ user: null })); else { dispatch(toast({ text: e.message, fail: true })); setTimeout(() => dispatch(loadSession()), 4000); } }
};

export function useData<T = any>(url: string | null) {
  const dispatch = useDispatch<any>();
  const e = useApp((s) => (url ? s.cache[url] : undefined));
  useEffect(() => {
    if (!url) return;
    watching.set(url, (watching.get(url) || 0) + 1);
    dispatch(load(url));
    return () => { const n = watching.get(url)! - 1; if (n) watching.set(url, n); else watching.delete(url); };
  }, [url, dispatch]);
  return { data: e?.data as T | undefined, error: e?.error };
}

/* Shows a message from the server on the box it is about. It goes away with the next key. */
function pointAt(field: string | undefined, message: string) {
  const name = field?.split('.').pop(); if (!name) return;
  const el = document.querySelector<HTMLInputElement>(`dialog[open] [name="${name}"]`) || document.querySelector<HTMLInputElement>(`form [name="${name}"]`);
  if (el?.setCustomValidity) { el.setCustomValidity(message); el.reportValidity(); }
}
/* Sends a change, shows what happened, then reloads whatever is on screen. */
export function useSend() {
  const dispatch = useDispatch<any>();
  const [busy, setBusy] = useState(false);
  const send = useCallback(async (method: string, url: string, body?: unknown, done?: string, quiet?: string[]) => {
    setBusy(true);
    try {
      const r = await call(method, url, body);
      if (done) dispatch(toast({ text: done }));
      await dispatch(refresh());
      return r ?? true;
    } catch (e: any) {
      if (e.code === 'LOGIN') dispatch(session({ user: null }));
      if (quiet?.includes(e.code)) throw e;
      if (e.code === 'CHECK_FORM') pointAt(e.extra?.field, e.message);
      dispatch(toast({ text: e.message, fail: true }));
      if (e.code === 'CHANGED') dispatch(refresh());
      return null;
    } finally { setBusy(false); }
  }, [dispatch]);
  return { send, busy };
}
