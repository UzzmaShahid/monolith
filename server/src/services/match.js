/*
  The heart of Monolith: pay only for what arrived.
  Compares three facts that come from three different people:
    ordered  (owner approved it)   counted  (site counted it at the gate)   billed (supplier asked for it)
  One order can come in parts and be billed in parts, so what is already paid is taken off first.
*/
const round = (n) => Math.round(n * 1000) / 1000; // steel is bought in parts of a tonne
const more = (a, b) => round(Math.max(0, a - b));

export const approvedQty = (o) => round(o.qty + (o.extraKept || 0)); // ordered, and any extra the owner decided to keep
export const extraQty = (o) => more(o.countedQty, approvedQty(o)); // came, but nobody approved it
export const unpaidArrived = (o) => more(o.countedQty, o.paidQty || 0);

export function matchOrder(o) {
  const { rate, bill, paidQty = 0 } = o;
  if (!bill) return null;
  const ordered = more(approvedQty(o), paidQty), arrived = more(o.countedQty, paidQty);
  const missing = more(bill.qty, arrived); // billed, but it did not come
  const extraRate = more(bill.rate, rate);
  const extra = more(arrived, ordered);
  const billShort = more(Math.min(arrived, ordered), bill.qty); // came, but it is not on this bill
  const toCome = more(ordered, arrived);
  const cheaper = bill.rate < rate * 0.9 ? more(rate, bill.rate) : 0; // so low that it may be a typing mistake
  const payQty = round(Math.min(ordered, arrived, bill.qty)), payRate = Math.min(rate, bill.rate);
  const payAmount = Math.round(payQty * payRate);
  const problem = extra ? 'extra' : missing ? 'missing' : extraRate ? 'price' : billShort ? 'short' : cheaper ? 'cheap' : toCome ? 'more' : null;
  return { ok: !problem, problem, missing, extraRate, extra, billShort, toCome, cheaper, payQty, payRate, payAmount, rest: more(ordered, payQty), saved: Math.max(0, Math.round(bill.qty * bill.rate) - payAmount) };
}

/* Where an approved order stands. "ready" only when all three numbers agree. A bill that comes first waits for the count. */
export function statusOf(o) {
  if (!unpaidArrived(o)) return 'approved';
  if (!o.bill?.at) return 'counted';
  return matchOrder(o).ok ? 'ready' : 'held';
}
export const addQty = (a, b) => round(a + b);
