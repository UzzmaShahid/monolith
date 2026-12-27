import { Supplier } from '../models/work.js';
import { bad, conflict } from '../errors.js';

const key = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// How many letters must change to turn one word into the other.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
export function alike(a, b) {
  const x = key(a), y = key(b), short = Math.min(x.length, y.length);
  return x === y || (short >= 4 && (x.includes(y) || y.includes(x))) || (short >= 5 && distance(x, y) <= 2);
}
/* The same supplier under two names would split its record in two, so ask first. */
export async function noTwin(company, name, sure, except) {
  const all = await Supplier.find({ company, _id: { $ne: except } }).select('name').lean();
  const same = all.find((s) => key(s.name) === key(name));
  if (same) throw conflict(`${same.name} is already in your list`, 'EXISTS');
  const near = !sure && all.find((s) => alike(s.name, name));
  if (near) throw conflict(`You already have ${near.name}. Is this the same supplier?`, 'SIMILAR', { similar: near.name });
}
export async function supplierFor(company, d) {
  if (d.supplier) {
    const s = await Supplier.findOne({ _id: d.supplier, company });
    if (!s) throw bad('Choose a supplier from the list');
    return s._id;
  }
  if (!d.supplierName) return undefined;
  const found = (await Supplier.find({ company }).select('name').lean()).find((s) => key(s.name) === key(d.supplierName));
  if (found) return found._id;
  await noTwin(company, d.supplierName, d.newSupplier);
  return (await Supplier.create({ company, name: d.supplierName }))._id;
}
