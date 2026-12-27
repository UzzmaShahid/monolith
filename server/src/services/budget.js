import { Order, Claim, Expense, Contract, CATEGORIES } from '../models/work.js';

/*
  Nothing here is stored. Totals are always added up from the orders, claims and expenses,
  so the budget can never disagree with them.
    spent    money that left
    promised approved or agreed in a contract, not paid yet
    waiting  asked for, not approved yet
*/
const pick = (statuses, value) => ({ $sum: { $cond: [{ $in: ['$status', statuses] }, value, 0] } });

export async function budgetsFor(company, projects) {
  const match = { company, project: { $in: projects.map((p) => p._id) } };
  const [orders, claimRows, expenses, contracts] = await Promise.all([
    Order.aggregate([{ $match: match }, { $group: {
      _id: { project: '$project', category: '$category' },
      waiting: pick(['requested', 'checked'], '$amount'),
      // After a part payment only the rest is still promised.
      promised: pick(['approved', 'counted', 'held', 'ready'], { $cond: [{ $gt: ['$paidQty', 0] }, { $round: [{ $multiply: ['$rate', { $subtract: [{ $add: ['$qty', { $ifNull: ['$extraKept', 0] }] }, '$paidQty'] }] }, 0] }, '$amount'] }),
      spent: { $sum: { $ifNull: ['$paidAmount', 0] } },
    } }]),
    Claim.aggregate([{ $match: match }, { $group: {
      _id: { project: '$project', user: '$by' },
      waiting: pick(['submitted', 'checked'], '$amount'),
      promised: pick(['approved'], '$amount'),
      spent: pick(['paid'], '$amount'),
    } }]),
    Expense.aggregate([{ $match: match }, { $group: {
      _id: { project: '$project', category: '$category' },
      spent: { $sum: { $cond: [{ $in: [{ $ifNull: ['$status', 'approved'] }, ['waiting', 'rejected']] }, 0, '$amount'] } },
      waiting: { $sum: { $cond: [{ $eq: ['$status', 'waiting'] }, '$amount', 0] } },
    } }]),
    Contract.find(match).lean(),
  ]);
  // A signed contract is promised money from the first day, even before the first claim.
  const key = (project, user) => `${project}:${user}`, agreed = new Map(contracts.map((c) => [key(c.project, c.user), c]));
  const claims = claimRows.map((r) => {
    const c = agreed.get(key(r._id.project, r._id.user)), _id = { project: r._id.project, category: 'subcontractors' };
    if (!c) return { ...r, _id };
    agreed.delete(key(r._id.project, r._id.user));
    return { _id, spent: r.spent, promised: Math.max(0, c.amount - r.spent), waiting: 0 };
  });
  for (const c of agreed.values()) claims.push({ _id: { project: c.project, category: 'subcontractors' }, spent: 0, promised: c.amount, waiting: 0 });

  const out = new Map();
  for (const p of projects) {
    const lines = {};
    for (const c of CATEGORIES) lines[c] = { budget: p.budget?.[c] || 0, spent: 0, promised: 0, waiting: 0 };
    out.set(String(p._id), lines);
  }
  for (const row of [...orders, ...claims, ...expenses]) {
    const line = out.get(String(row._id.project))[row._id.category];
    for (const k of ['spent', 'promised', 'waiting']) line[k] += row[k] || 0;
  }
  for (const [key, lines] of out) {
    const total = { budget: 0, spent: 0, promised: 0, waiting: 0 };
    for (const c of CATEGORIES) {
      const l = lines[c];
      l.left = l.budget - l.spent - l.promised;
      for (const k in total) total[k] += l[k];
    }
    total.left = total.budget - total.spent - total.promised;
    total.used = total.budget ? Math.round(((total.spent + total.promised) / total.budget) * 100) : 0;
    out.set(key, { lines, total });
  }
  return out;
}
export const budgetFor = async (company, project) => (await budgetsFor(company, [project])).get(String(project._id));
