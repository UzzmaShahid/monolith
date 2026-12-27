'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { Provider, useDispatch } from 'react-redux';
import { store, toast, useApp } from '@/lib/store';

/* What is wrong with the words in a box? The server checks the same things again. */
function complain(el: HTMLInputElement | HTMLTextAreaElement): string {
  const v = el.value.trim(), letters = (v.match(/\p{L}/gu) || []).length;
  if (el.required && el.value && !v) return 'This is empty';
  if (!v) return '';
  if (el instanceof HTMLInputElement && el.type === 'number' && (!el.step || el.step === '1') && v.includes('.')) return 'Use a whole number, without a point';
  switch (el.dataset.check) {
    case 'person': return letters >= 2 && /^[\p{L}\p{M} .'’-]+$/u.test(v) ? '' : 'Use letters only, like Ali Khan';
    case 'words': return letters ? '' : 'Write it in words, not only numbers';
    case 'says': return /[\p{L}\p{N}]/u.test(v) ? '' : 'Write a few words';
    case 'phone': return /^\+?[\d\s-]+$/.test(v) && (/^0\d{9,10}$/.test(v.replace(/\D/g, '')) || /^\+?\d{11,15}$/.test(v.replace(/[\s-]/g, ''))) ? '' : 'Check the phone number, like 0300 1234567';
    case 'password': return /\p{L}/u.test(v) && /\d/.test(v) ? '' : 'Use letters and at least one number';
    default: return '';
  }
}
function Toast() {
  const t = useApp((s) => s.toast), dispatch = useDispatch(), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!t) return;
    box.current?.showPopover?.(); // keeps the message in front of open windows such as Edit
    const x = setTimeout(() => dispatch(toast(null)), t.fail ? 6000 : 3000);
    return () => clearTimeout(x);
  }, [t, dispatch]);
  // Watches every box in the app, so no form can forget to.
  useEffect(() => {
    const say = (text: string) => dispatch(toast({ text, fail: true }));
    const isNum = (el: any): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'number';
    const before = (e: InputEvent) => {
      const el = e.target;
      if (!isNum(el) || !e.data) return;
      const plain = e.data.replace(/(rs\.?|[,\s])/gi, ''), dots = (!el.step || el.step === '1') && e.data.includes('.');
      if (e.data.length > 1 && plain !== e.data && /^\d+(\.\d+)?$/.test(plain)) { e.preventDefault(); document.execCommand('insertText', false, plain); return; } // a pasted "Rs 5,000"
      if (/[^\d.]/.test(e.data)) { e.preventDefault(); say('Use numbers only, like 500000'); }
      else if (dots) say('Use a whole number, without a point'); // the point stays, or 2.5 would turn into 25
      else if (el.value.replace(/\D/g, '').length >= 13) { e.preventDefault(); say('That number is too long'); }
    };
    const input = (e: Event) => {
      const el = e.target as HTMLInputElement | HTMLTextAreaElement;
      if (isNum(el) && /^0+\d/.test(el.value)) el.value = el.value.replace(/^0+(?=\d)/, ''); // 098 is 98
      el.setCustomValidity?.(complain(el));
    };
    const focus = (e: FocusEvent) => { if (isNum(e.target) && e.target.value === '0') e.target.select(); };
    const wheel = (e: Event) => { if (isNum(e.target) && document.activeElement === e.target) e.target.blur(); }; // scrolling must not change a price
    document.addEventListener('beforeinput', before); document.addEventListener('input', input, true); document.addEventListener('focusin', focus); document.addEventListener('wheel', wheel, { passive: true });
    return () => { document.removeEventListener('beforeinput', before); document.removeEventListener('input', input, true); document.removeEventListener('focusin', focus); document.removeEventListener('wheel', wheel); };
  }, [dispatch]);
  return <div role="status" aria-live="polite">{t && <div key={t.id} ref={box} popover="manual" className={`toast ${t.fail ? 'fail' : ''}`}>{t.text}</div>}</div>;
}
export const Providers = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}<Toast /></Provider>;
