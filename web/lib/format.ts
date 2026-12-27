export const rs = (n: number) => (n < 0 ? '-' : '') + 'Rs ' + Math.round(Math.abs(n)).toLocaleString('en-US');
/* A price for one piece keeps its paisa: Rs 17.5 is not Rs 18. */
export const rsEach = (n = 0) => 'Rs ' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const rsM = (n: number) => (Math.abs(n) >= 1e6 ? (n < 0 ? '-' : '') + 'Rs ' + (Math.abs(n) / 1e6).toFixed(2) + 'M' : rs(n));
export const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
const D = (o: Intl.DateTimeFormatOptions, tz?: string) => (d: string) => new Date(d).toLocaleDateString('en-GB', { ...o, timeZone: tz });
export const day = D({ day: 'numeric', month: 'long' }, 'UTC'); // calendar days
export const longDay = D({ day: 'numeric', month: 'long', year: 'numeric' }, 'UTC');
export function when(d: string) {
  const t = new Date(d), now = new Date(), time = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  if (t.toDateString() === now.toDateString()) return time;
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export const whenFull = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) + ', ' + new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
export const daysAgo = (d: string) => Math.floor((Date.now() - +new Date(d)) / 864e5);
export const STATUS: Record<string, [string, string]> = {
  requested: ['Asked', 'look'], checked: ['Checked', 'look'], approved: ['On the way', 'blue'], counted: ['Arrived', 'blue'], held: ['On hold', 'stop'], ready: ['Ready to pay', 'ok'], paid: ['Paid', 'ok'], rejected: ['Rejected', ''],
  submitted: ['Asked', 'look'], billed: ['Billed', ''], chased: ['Supplier asked', ''], cancelled: ['Cancelled', ''], changed: ['Changed', ''], recounted: ['Count corrected', ''], rebilled: ['Bill changed', ''], waiting: ['Waiting for owner', 'look'],
  partpaid: ['Part paid', ''], repriced: ['New price', ''], kept: ['Extra kept', ''], sentback: ['Sent back', ''], closed: ['Closed', ''],
};
/* Says what is needed next, not only what happened. */
export function orderLabel(o: any, office: boolean): string | undefined {
  if (!office) return o.status === 'paid' ? 'Finished' : o.status === 'counted' && o.countedQty < o.approvedQty ? 'Part arrived' : undefined;
  if (o.extra > 0) return 'More arrived';
  if (o.status === 'held') return ({ short: 'Bill is short', cheap: 'Check the price', more: 'Part arrived' } as any)[o.match?.problem];
  if (o.status === 'approved') return o.bill ? 'Waiting for count' : o.paidQty ? 'Rest to come' : undefined;
  if (o.status === 'counted') return o.countedQty < o.approvedQty ? 'Part arrived' : 'Arrived, add bill';
}
/* One short line for what is wrong. */
export function orderProblem(o: any): string | null {
  const m = o.match, item = o.item.toLowerCase();
  if (o.extra > 0) return `${num(o.extra)} ${item} more than ordered`;
  if (o.status !== 'held' || !m) return null;
  return { missing: `${num(m.missing)} ${item} missing`, price: 'The price is higher', short: `The bill is ${num(m.billShort)} short`, cheap: 'The price is very low', more: `${num(m.toCome)} ${item} still to come` }[m.problem as string] || null;
}
export const UNITS = ['bags', 'kg', 'tonnes', 'pieces', 'boxes', 'truckloads', 'feet', 'square feet', 'cubic feet', 'metres', 'litres', 'rolls', 'sets', 'days', 'months'];
export const whole = (unit: string) => ['bags', 'pieces', 'boxes', 'truckloads', 'rolls', 'sets'].includes(unit);
export const stepFor = (unit: string) => (whole(unit) ? { step: '1', min: '1' } : { step: '0.001', min: '0.001' });
/* "098" becomes "98", letters go away, and there is never more than one point. */
export const cleanNum = (s: string) => { const [a, ...b] = s.replace(/[^\d.]/g, '').split('.'); return (a.replace(/^0+(?=\d)/, '') + (b.length ? '.' + b.join('').slice(0, 3) : '')).slice(0, 12); };
export const WEATHER: Record<string, string> = { clear: '☀️', hot: '🥵', rain: '🌧️', fog: '🌫️', wind: '💨' };
export const SEE: Record<string, string> = { office: 'Office only', team: 'Team', everyone: 'Everyone, with the client' };
/* 0300 1234567 becomes 923001234567, the way WhatsApp wants it. */
export const waNumber = (p: string) => { const d = p.replace(/\D/g, ''); return d.startsWith('00') ? d.slice(2) : d.startsWith('0') ? '92' + d.slice(1) : d; };
export const ROLE: Record<string, string> = { owner: 'Owner', manager: 'Manager', engineer: 'Site engineer', subcontractor: 'Subcontractor', client: 'Client', platform_admin: 'Platform admin' };
export const CATS = ['materials', 'labour', 'subcontractors', 'equipment'] as const;
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const todayISO = (plus = 0) => { const d = new Date(Date.now() + plus * 864e5); return new Date(+d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const ints = (s: FormDataEntryValue | null) => Math.round(Number(String(s ?? '').replace(/,/g, '')) || 0);
