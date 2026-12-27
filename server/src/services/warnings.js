import { Order } from '../models/work.js';
import { budgetsFor } from './budget.js';

const rs = (n) => 'Rs ' + Math.round(n).toLocaleString('en-US');
const each = (n) => 'Rs ' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const DAY = 86400000;

// How often each supplier delivered less than they billed.
export async function supplierRecords(company, ids) {
  const rows = await Order.aggregate([
    { $match: { company, supplier: ids ? { $in: ids } : { $ne: null }, $or: [{ 'bill.at': { $exists: true } }, { paidQty: { $gt: 0 } }] } },
    { $group: {
      _id: '$supplier', bills: { $sum: 1 },
      short: { $sum: { $cond: [{ $or: [{ $gt: ['$hold.missing', 0] }, { $gt: ['$hold.extraRate', 0] }] }, 1, 0] } },
      saved: { $sum: '$saved' },
    } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

/* What the owner should know before saying yes. Each warning has a short tag and a full sentence behind it. */
export async function warningsFor(company, orders, projects) {
  const budgets = await budgetsFor(company, projects);
  const records = await supplierRecords(company, orders.map((o) => o.supplier?._id || o.supplier).filter(Boolean));
  const out = new Map();
  for (const o of orders) {
    const list = [];
    const pid = String(o.project._id || o.project);
    const b = budgets.get(pid);
    if (b && o.amount) {
      const line = b.lines[o.category];
      const project = projects.find((p) => String(p._id) === pid);
      const after = b.total.left - o.amount;
      if (after < 0) list.push({ key: 'over', level: 'stop', tag: 'Over budget', text: `This takes ${project.name} ${rs(-after)} over its whole budget.` });
      else if (line.left - o.amount < 0) list.push({ key: 'line', level: 'stop', tag: 'Over budget', text: `This takes ${o.category} ${rs(o.amount - line.left)} over its budget.` });
      else if (after < b.total.budget * 0.05) list.push({ key: 'low', level: 'stop', tag: 'Budget almost gone', text: `Only ${rs(after)} would be left for ${project.name}.` });
    }
    if (o.rate) {
      const last = await Order.findOne({ company, itemKey: o.itemKey, unit: o.unit, _id: { $ne: o._id }, createdAt: { $lt: o.createdAt }, rate: { $gt: 0 }, status: { $in: ['approved', 'counted', 'held', 'ready', 'paid'] } }).sort({ createdAt: -1 }).lean();
      if (last) {
        const diff = o.rate - last.rate;
        if (diff > 0) list.push({ key: 'price', level: diff / last.rate > 0.1 ? 'stop' : 'look', tag: 'Price went up', text: `${each(diff)} more per unit than order ${last.number}, which cost ${each(last.rate)}.` });
        else list.push({ key: 'price', level: 'good', tag: diff < 0 ? 'Cheaper than before' : 'Same price as before', text: `Order ${last.number} cost ${each(last.rate)} per unit.` });
      }
    }
    const twin = await Order.findOne({ company, project: pid, itemKey: o.itemKey, _id: { $ne: o._id }, status: { $nin: ['rejected', 'cancelled'] }, createdAt: { $gt: new Date(+o.createdAt - 3 * DAY), $lt: o.createdAt } }).lean();
    if (twin) list.push({ key: 'twin', level: 'look', tag: 'Asked twice?', text: `Order ${twin.number} asked for the same thing at this site within three days.` });
    const rec = records.get(String(o.supplier?._id || o.supplier));
    if (rec?.short) list.push({ key: 'supplier', level: 'look', tag: 'Supplier was short', text: `${rec.short} of ${rec.bills} bills from this supplier did not match what arrived.` });
    const rank = { stop: 0, look: 1, good: 2 };
    out.set(String(o._id), list.sort((x, y) => rank[x.level] - rank[y.level]));
  }
  return out;
}
