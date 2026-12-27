import { Order, Project, Supplier } from '../models/work.js';
import { Company, User } from '../models/people.js';
import { bad, conflict, notFound } from '../errors.js';
import { checkUnit, notPast } from '../schemas.js';
import { budgetFor } from '../services/budget.js';
import { supplierFor } from '../services/suppliers.js';
import { projectScope } from '../middleware/index.js';
import { matchOrder, statusOf, approvedQty, extraQty, unpaidArrived, addQty } from '../services/match.js';
import { warningsFor } from '../services/warnings.js';
import { record } from '../services/audit.js';
import { attach } from './files.js';
import { changed, notify } from '../realtime.js';

const nice = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const rs = (n) => 'Rs ' + Number(n).toLocaleString('en-US');
const MONEY_STEPS = ['billed', 'rebilled', 'paid', 'partpaid', 'repriced', 'chased'];
const LIVE = ['approved', 'counted', 'held', 'ready'];
const what = (o) => `${o.item}, ${nice(o.qty)} ${o.unit}`;
const link = (o) => `/app/orders/${o._id}`;
const step = (o, status, user, text = '') => o.steps.push({ status, by: user._id, at: new Date(), text });

/* Engineers never see prices, bills or payments. */
export function orderView(o, user, warnings, can) {
  const money = user.role !== 'engineer';
  const m = o.bill?.at && o.status !== 'paid' ? matchOrder(o) : null;
  return {
    id: o._id, number: o.number, item: o.item, unit: o.unit, qty: o.qty, approvedQty: approvedQty(o), extraKept: o.extraKept || 0, extra: LIVE.includes(o.status) ? extraQty(o) : 0, category: o.category, note: o.note, neededBy: o.neededBy,
    status: !money && ['held', 'ready'].includes(o.status) ? 'counted' : o.status,
    project: o.project?.name ? { id: o.project._id, name: o.project.name } : { id: o.project },
    ...(can ? { can } : {}),
    supplier: o.supplier?.name ? { id: o.supplier._id, name: o.supplier.name, ...(money ? { phone: o.supplier.phone } : {}) } : null,
    countedQty: o.countedQty, createdAt: o.createdAt,
    counts: o.counts.map((c) => ({ qty: c.qty, at: c.at, note: c.note, photos: c.photos, by: c.by?.name })),
    steps: o.steps.filter((s) => money || !MONEY_STEPS.includes(s.status)).map((s) => ({ status: s.status, at: s.at, by: s.by?.name, text: money || !['checked', 'approved'].includes(s.status) ? s.text : '' })),
    ...(money ? {
      rate: o.rate, amount: o.amount, paidQty: o.paidQty || 0, paidAmount: o.paidAmount, unpaidArrived: unpaidArrived(o), payments: (o.payments || []).map((p) => ({ qty: p.qty, amount: p.amount, at: p.at, reference: p.reference, photo: p.photo })), saved: o.saved, chasedAt: o.hold?.chasedAt,
      bill: o.bill?.at ? { qty: o.bill.qty, rate: o.bill.rate, amount: o.bill.amount, reference: o.bill.reference, photo: o.bill.photo, at: o.bill.at } : null,
      match: m, warnings: warnings || [],
    } : {}),
  };
}

const allowedProjects = (user) => Project.find(projectScope(user)).lean();
async function load(req) {
  const o = await Order.findOne({ _id: req.params.id, company: req.user.company });
  if (!o || !(await Project.exists({ _id: o.project, ...projectScope(req.user) }))) throw notFound('Order not found');
  return o;
}
function must(o, ...statuses) { if (!statuses.includes(o.status)) throw conflict('This order has already moved on. Reload the page.', 'CHANGED'); }
/*
  Who may do what, in one place.
  The person who counts must not be the person who buys, so when a site has an engineer only the engineer counts.
*/
async function rights(o, user) {
  const p = await Project.findById(o.project._id || o.project).select('members').lean();
  const engineers = await User.find({ _id: { $in: p.members }, role: 'engineer', active: true }).select('name').lean();
  const office = ['owner', 'manager'].includes(user.role), owner = user.role === 'owner';
  const asker = String(o.steps[0]?.by?._id || o.steps[0]?.by) === String(user._id);
  const counter = user.role === 'engineer' || (office && !engineers.length), early = ['requested', 'checked'].includes(o.status), live = LIVE.includes(o.status), hasBill = Boolean(o.bill?.at);
  return {
    edit: early && (office || asker),
    reprice: early && office,
    cancel: early ? owner || asker : owner && ['approved', 'held'].includes(o.status) && o.countedQty === 0,
    count: counter && live && o.countedQty < approvedQty(o),
    fixCount: counter && live && o.counts.length > 0,
    addBill: office && live && !hasBill,
    fixBill: office && live && hasBill,
    newPrice: owner && live, // after approval a new price needs the owner and a reason
    extra: owner && live && extraQty(o) > 0,
    ask: office && live && o.countedQty > 0 && !extraQty(o) && (hasBill ? !matchOrder(o).ok : o.countedQty < approvedQty(o)), // nothing to ask before somebody has counted
    close: owner && live && o.paidQty > 0 && !hasBill,
    counters: live ? engineers.map((e) => e.name) : undefined,
  };
}
async function mayI(req, o, what, message = 'You cannot do this now') { if (!(await rights(o, req.user))[what]) throw conflict(message, 'NOT_NOW'); }

async function full(o, user) {
  await o.populate([{ path: 'project', select: 'name budget' }, { path: 'supplier', select: 'name phone' }, { path: 'steps.by', select: 'name' }, { path: 'counts.by', select: 'name' }]);
  let w;
  if (['requested', 'checked'].includes(o.status) && user.role !== 'engineer') w = (await warningsFor(user.company, [o], [o.project])).get(String(o._id));
  return orderView(o, user, w, await rights(o, user));
}
async function people(o, ...roles) {
  const p = await Project.findById(o.project._id || o.project).select('members').lean();
  const users = await User.find({ company: o.company, active: true, $or: [{ role: { $in: roles.filter((r) => r === 'owner') } }, { role: { $in: roles }, _id: { $in: p.members } }] }).select('_id').lean();
  return users.map((u) => u._id);
}
async function finish(req, res, o, text, { tell = [], note, status = 200 } = {}) {
  await record(req.user, 'order', text, { project: o.project._id || o.project, link: link(o) });
  const order = await full(o, req.user); // also loads the name of the site
  await notify(tell.filter((t) => !req.user._id.equals(t)), `${o.project.name}: ${note || text}`, link(o));
  changed(req.user.company, 'orders');
  res.status(status).json({ order });
}

export async function list(req, res) {
  const projects = await allowedProjects(req.user);
  const q = { company: req.user.company, project: { $in: projects.map((p) => p._id) } };
  if (req.query.project) q.project = projects.find((p) => String(p._id) === req.query.project)?._id || null;
  const groups = { open: ['requested', 'checked', 'approved', 'counted', 'held', 'ready'], decide: ['requested', 'checked'], arriving: ['approved'], held: ['held'], done: ['paid', 'rejected', 'cancelled'] };
  const g = groups[String(req.query.show || '')];
  if (g && !(req.user.role === 'engineer' && req.query.show === 'held')) q.status = { $in: g };
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const rows = await Order.find(q).sort({ number: -1 }).skip((page - 1) * 30).limit(31).populate('project', 'name').populate('supplier', 'name phone').lean();
  res.json({ orders: rows.slice(0, 30).map((o) => orderView(o, req.user)), more: rows.length > 30 });
}
export async function read(req, res) { res.json({ order: await full(await load(req), req.user) }); }

export async function create(req, res) {
  const d = req.data, user = req.user;
  const project = await Project.findOne({ _id: d.project, status: 'active', ...projectScope(user) });
  if (!project) throw bad('Choose a project from the list');
  checkUnit(d.unit, d.qty); notPast(d.neededBy);
  const priced = user.role !== 'engineer' && d.rate && (d.supplier || d.supplierName);
  const supplier = priced ? await supplierFor(user.company, d) : undefined;
  const { orderCounter } = await Company.findByIdAndUpdate(user.company, { $inc: { orderCounter: 1 } }, { returnDocument: 'after' });
  const o = new Order({
    company: user.company, project: project._id, number: orderCounter, item: d.item, itemKey: d.item.toLowerCase().replace(/\s+/g, ' '), unit: d.unit, qty: d.qty,
    category: d.category, neededBy: d.neededBy, note: d.note,
  });
  step(o, 'requested', user);
  if (priced) {
    Object.assign(o, { supplier, rate: d.rate, amount: Math.round(d.rate * d.qty), status: 'checked' });
    step(o, 'checked', user);
  }
  await o.save();
  await finish(req, res, o, `Asked for ${what(o)}`, { tell: await people(o, priced ? 'owner' : 'manager', 'owner'), note: `New order, ${what(o)}`, status: 201 });
}

export async function check(req, res) {
  const o = await load(req); must(o, 'requested', 'checked');
  const before = o.status === 'checked' ? o.rate : null;
  o.supplier = await supplierFor(req.user.company, req.data);
  o.rate = req.data.rate; o.amount = Math.round(o.rate * o.qty); o.status = 'checked';
  step(o, 'checked', req.user, before ? 'Price changed' : '');
  // Small, clean orders do not have to wait for the owner.
  const p = await Project.findById(o.project).lean();
  const w = (await warningsFor(req.user.company, [o], [p])).get(String(o._id));
  const quick = req.user.role === 'manager' && o.amount <= req.company.managerLimit && !w.some((x) => x.level !== 'good');
  if (quick) { o.status = 'approved'; step(o, 'approved', req.user, 'Within the manager limit'); }
  await o.save();
  await finish(req, res, o, `${quick ? 'Checked and approved' : before ? `Changed the price from Rs ${before.toLocaleString('en-US')} to Rs ${o.rate.toLocaleString('en-US')} for` : 'Checked'} ${what(o)}`, quick ? { tell: await people(o, 'owner', 'engineer'), note: `Approved: ${what(o)}` } : { tell: await people(o, 'owner'), note: `Waiting for you: ${what(o)}` });
}

export async function approve(req, res) {
  const o = await load(req); must(o, 'checked');
  const p = await Project.findById(o.project).lean();
  const over = (await warningsFor(req.user.company, [o], [p])).get(String(o._id)).find((w) => ['over', 'line'].includes(w.key));
  if (over && !req.data.evenIfOver) throw conflict(over.text, 'OVER_BUDGET');
  o.status = 'approved';
  step(o, 'approved', req.user, over ? 'Over budget' : '');
  await o.save();
  await finish(req, res, o, `Approved ${what(o)}${over ? ', over budget' : ''}`, { tell: await people(o, 'manager', 'engineer') });
}
export async function reject(req, res) {
  const o = await load(req); must(o, ...(req.user.role === 'owner' ? ['requested', 'checked'] : ['requested']));
  o.status = 'rejected'; step(o, 'rejected', req.user, req.data.reason);
  await o.save();
  await finish(req, res, o, `Rejected ${what(o)}`, { tell: await people(o, 'manager', 'engineer') });
}

// Fix a mistake while nothing has been approved.
export async function edit(req, res) {
  const o = await load(req); await mayI(req, o, 'edit', 'This order can no longer be changed. Cancel it and make a new one.');
  const was = what(o), d = req.data, engineer = req.user.role === 'engineer';
  checkUnit(d.unit, d.qty, o.unit); notPast(d.neededBy, o.neededBy);
  Object.assign(o, { ...d, neededBy: d.neededBy, itemKey: d.item.toLowerCase().replace(/\s+/g, ' ') });
  if (o.status === 'checked') {
    // The price was for the old order. If the site changes it, the office looks again.
    if (engineer) Object.assign(o, { status: 'requested', rate: undefined, supplier: undefined, amount: 0 });
    else o.amount = Math.round(o.rate * o.qty);
  }
  step(o, 'changed', req.user, was === what(o) ? '' : `${was} to ${what(o)}`);
  await o.save();
  await finish(req, res, o, `Changed order ${o.number}: ${was} to ${what(o)}`, { tell: await people(o, 'manager', 'owner') });
}
export async function cancel(req, res) {
  const o = await load(req); await mayI(req, o, 'cancel', o.countedQty ? 'Something has already arrived, so this cannot be cancelled' : 'Only the owner can cancel this now');
  o.status = 'cancelled'; step(o, 'cancelled', req.user, req.data.reason);
  await o.save();
  await finish(req, res, o, `Cancelled ${what(o)}: ${req.data.reason}`, { tell: await people(o, 'manager', 'owner', 'engineer') });
}

// After every change, compare the three facts again.
// "mistake" means our own typing was wrong, so the supplier's record starts clean.
function compare(o, mistake = false) {
  o.status = statusOf(o);
  const m = o.bill?.at ? matchOrder(o) : null;
  if (!m) return null;
  if (mistake) o.hold = { chasedAt: o.hold?.chasedAt };
  // Keep the largest difference: it is the supplier's record, even if they put it right later.
  // A bill that comes before the goods is not counted against the supplier.
  o.hold = { missing: Math.max(unpaidArrived(o) ? m.missing : 0, o.hold?.missing || 0), extraRate: Math.max(m.extraRate, o.hold?.extraRate || 0), chasedAt: o.hold?.chasedAt };
  return m;
}
function news(o, m) {
  const n = (x) => `${nice(x)} ${o.unit}`;
  if (extraQty(o)) return `${n(extraQty(o))} more than ordered. Keep or send back? ${o.item}`;
  if (!m) return null;
  if (!unpaidArrived(o)) return `Bill is here, waiting for the count: ${o.item}`;
  return { missing: `${n(m.missing)} missing, payment on hold: ${o.item}`, price: `The bill has a higher price, payment on hold: ${o.item}`, short: `The bill is ${n(m.billShort)} short: ${o.item}`, cheap: `The bill has a very low price, check it: ${o.item}`, more: `${n(m.toCome)} still to come: ${o.item}` }[m.problem] || `Ready to pay: ${what(o)}`;
}
const setAmount = (o) => { o.amount = Math.round(o.rate * approvedQty(o)); };

export async function count(req, res) {
  const o = await load(req); must(o, ...LIVE);
  await mayI(req, o, 'count', req.user.role === 'engineer' ? 'Everything is already counted. Fix the count if it is wrong.' : 'The site engineer counts this. The person who buys must not be the one who counts.');
  const d = req.data, total = addQty(o.countedQty, d.qty), due = approvedQty(o);
  checkUnit(o.unit, d.qty, o.unit);
  if (total > due * 2) throw bad('That is far more than was ordered. Check the number.');
  if (total < due && !d.photos.length) throw bad('Add a photo, because some are missing', 'PHOTO_NEEDED');
  await attach(d.photos, req.user, o.project);
  o.counts.push({ qty: d.qty, by: req.user._id, at: new Date(), photos: d.photos, note: d.note });
  o.countedQty = total;
  step(o, 'counted', req.user, `${nice(d.qty)} ${o.unit}`);
  const m = compare(o);
  await o.save();
  const short = addQty(due, -total);
  await finish(req, res, o, `Counted ${nice(d.qty)} ${o.unit} of ${o.item}`, { tell: await people(o, 'owner', 'manager'), note: news(o, m) || (short > 0 ? `${nice(short)} ${o.unit} of ${o.item} still missing` : `All here: ${what(o)}`) });
}

// The first number stays in the history. This only adds a correction.
export async function fixCount(req, res) {
  const o = await load(req); await mayI(req, o, 'fixCount', 'This count can no longer be changed');
  const { total, reason, photos } = req.data, was = o.countedQty;
  if (total === was) throw bad('That is the same number');
  checkUnit(o.unit, total, o.unit);
  if (total < (o.paidQty || 0)) throw bad(`${nice(o.paidQty)} ${o.unit} are already paid, so it cannot be less`);
  if (total > approvedQty(o) * 2) throw bad('That is far more than was ordered. Check the number.');
  if (total < approvedQty(o) && !photos.length && !o.counts.some((c) => c.photos.length)) throw bad('Add a photo, because some are missing', 'PHOTO_NEEDED');
  await attach(photos, req.user, o.project);
  o.counts.push({ qty: addQty(total, -was), by: req.user._id, at: new Date(), photos, note: `Corrected from ${nice(was)} to ${nice(total)}: ${reason}` });
  o.countedQty = total;
  // Extra that the owner kept, but that never really came, is not promised money any more.
  if (o.extraKept) { o.extraKept = Math.max(0, Math.min(o.extraKept, addQty(total, -o.qty))); setAmount(o); }
  step(o, 'recounted', req.user, `${nice(was)} to ${nice(total)}`);
  const m = compare(o, true);
  await o.save();
  await finish(req, res, o, `Corrected the count of ${o.item} from ${nice(was)} to ${nice(total)}: ${reason}`, { tell: await people(o, 'owner', 'manager'), note: news(o, m) || `Count corrected: ${o.item}, ${nice(total)} ${o.unit}` });
}

export async function bill(req, res) {
  const o = await load(req); must(o, ...LIVE);
  const d = req.data, old = o.bill?.at ? { qty: o.bill.qty, rate: o.bill.rate, photo: o.bill.photo } : null;
  checkUnit(o.unit, d.qty, o.unit);
  if (old && !d.because) throw bad('Say why the bill is changing');
  if (old && old.qty === d.qty && old.rate === d.rate && (o.bill.reference || '') === d.reference && !d.photo) throw bad('That is the same bill');
  // The same bill paid twice is a common trick, so an old number asks again.
  if (d.reference && !d.sure) {
    const same = new RegExp(`^\\s*${d.reference.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
    const used = (o.payments || []).some((p) => same.test(p.reference || '')) ? o : await Order.findOne({ company: o.company, supplier: o.supplier, _id: { $ne: o._id }, $or: [{ 'bill.reference': same }, { 'payments.reference': same }] }).select('number item').lean();
    if (used) throw conflict(`Bill ${d.reference} from this supplier was already used on order ${used.number}, ${used.item}.`, 'SAME_BILL');
  }
  if (d.photo) await attach([d.photo], req.user, o.project, { imagesOnly: false, office: true });
  o.bill = { qty: d.qty, rate: d.rate, reference: d.reference, photo: d.photo || old?.photo, amount: Math.round(d.qty * d.rate), by: req.user._id, at: new Date() };
  const changedNumbers = old && (old.qty !== d.qty || old.rate !== d.rate);
  step(o, old ? 'rebilled' : 'billed', req.user, changedNumbers ? `${nice(old.qty)} at Rs ${nice(old.rate)} to ${nice(d.qty)} at Rs ${nice(d.rate)}` : `${nice(d.qty)} ${o.unit}`);
  const m = compare(o, d.because === 'typing');
  await o.save();
  await finish(req, res, o, old ? `Changed the bill for ${what(o)}${changedNumbers ? ` from ${nice(old.qty)} at Rs ${nice(old.rate)} to ${nice(d.qty)} at Rs ${nice(d.rate)}` : ''} (${d.because === 'typing' ? 'typing mistake' : 'new bill from supplier'})` : `Bill added for ${what(o)}`, { tell: await people(o, 'owner', 'manager'), note: news(o, m) });
}

export async function pay(req, res) {
  const o = await load(req);
  if (o.status === 'approved' && o.bill?.at) throw conflict('Nothing has arrived yet, so there is nothing to pay', 'NOTHING_ARRIVED');
  must(o, 'ready', 'held');
  const m = matchOrder(o), n = (x) => `${nice(x)} ${o.unit}`;
  if (m.extra) throw conflict(`First say if you keep the ${n(m.extra)} that nobody ordered`, 'DECIDE_EXTRA');
  if (m.payAmount <= 0) throw conflict('Nothing has arrived yet, so there is nothing to pay', 'NOTHING_ARRIVED');
  if (m.rest && !req.data.rest) throw conflict(`${n(m.rest)} would be left. Choose: wait for the rest, or finish the order.`, 'CHOOSE');
  if (m.billShort && req.data.rest === 'close') throw conflict(`${n(m.billShort)} arrived but are not on this bill, so the order must stay open`, 'NOT_BILLED');
  const wait = m.rest > 0 && req.data.rest === 'wait';
  o.payments.push({ qty: m.payQty, rate: m.payRate, amount: m.payAmount, billQty: o.bill.qty, reference: o.bill.reference, photo: o.bill.photo, by: req.user._id, at: new Date() });
  o.paidQty = addQty(o.paidQty || 0, m.payQty); o.paidAmount += m.payAmount; o.saved += m.saved;
  step(o, wait ? 'partpaid' : 'paid', req.user, wait ? `${n(m.payQty)}, waiting for ${n(m.rest)}` : m.rest ? `${n(m.payQty)}, finished without ${n(m.rest)}` : n(m.payQty));
  if (wait) { o.bill = undefined; o.status = statusOf(o); } else o.status = 'paid';
  await o.save();
  await finish(req, res, o, `Paid ${rs(m.payAmount)} for ${n(m.payQty)} of ${o.item}${m.saved ? `, saved ${rs(m.saved)}` : ''}${wait ? `. ${n(m.rest)} still open` : ''}`, { tell: await people(o, 'manager') });
}
// The rest will never come. The order ends with what was already paid.
export async function close(req, res) {
  const o = await load(req); await mayI(req, o, 'close', 'This order cannot be closed now');
  const rest = addQty(approvedQty(o), -o.paidQty);
  o.status = 'paid'; step(o, 'closed', req.user, `Without ${nice(rest)} ${o.unit}: ${req.data.reason}`);
  await o.save();
  await finish(req, res, o, `Closed ${o.item} without the last ${nice(rest)} ${o.unit}: ${req.data.reason}`, { tell: await people(o, 'manager', 'engineer'), note: `Order ${o.number} is closed. No more ${o.item} will come.` });
}

// Would this extra money go over the budget? The owner may still say yes.
async function checkBudget(o, extraMoney, sure) {
  if (sure || extraMoney <= 0) return;
  const b = await budgetFor(o.company, await Project.findById(o.project).lean()), left = Math.min(b.lines[o.category].left, b.total.left);
  if (extraMoney > left) throw conflict(`This goes ${rs(Math.round(extraMoney - left))} over the budget.`, 'OVER_BUDGET');
}
// More came than was ordered. The owner keeps it (and it becomes part of the order) or sends it back.
export async function decideExtra(req, res) {
  const o = await load(req); await mayI(req, o, 'extra', 'There is nothing extra on this order');
  const n = extraQty(o), text = `${nice(n)} ${o.unit}`, { keep, evenIfOver } = req.data;
  if (keep) {
    await checkBudget(o, n * o.rate, evenIfOver);
    o.extraKept = addQty(o.extraKept || 0, n); setAmount(o);
  } else {
    o.counts.push({ qty: -n, by: req.user._id, at: new Date(), photos: [], note: `Sent back ${text}` });
    o.countedQty = addQty(o.countedQty, -n);
  }
  step(o, keep ? 'kept' : 'sentback', req.user, text);
  // Goods we chose to send back are not a delivery the supplier missed.
  if (o.bill?.at && !keep) { o.status = statusOf(o); } else compare(o);
  await o.save();
  await finish(req, res, o, `${keep ? 'Kept' : 'Sent back'} ${text} extra of ${o.item}`, { tell: await people(o, 'manager', 'engineer'), note: keep ? `Keep the extra ${text} of ${o.item}` : `Send back ${text} of ${o.item}` });
}
export async function newPrice(req, res) {
  const o = await load(req); await mayI(req, o, 'newPrice', 'The price can only be changed after approval and before payment');
  const { rate, reason, evenIfOver } = req.data, was = o.rate;
  if (rate === was) throw bad('That is the same price');
  await checkBudget(o, (rate - was) * addQty(approvedQty(o), -(o.paidQty || 0)), evenIfOver);
  o.rate = rate; setAmount(o);
  step(o, 'repriced', req.user, `${rs(was)} to ${rs(rate)}: ${reason}`);
  if (o.hold) o.hold.extraRate = 0; // the owner agreed, so it is no longer the supplier's mistake
  const m = compare(o);
  await o.save();
  await finish(req, res, o, `Accepted a new price for ${what(o)}, from ${rs(was)} to ${rs(rate)}: ${reason}`, { tell: await people(o, 'manager'), note: m?.ok ? `Ready to pay: ${what(o)}` : `New price for ${o.item}: ${rs(rate)}` });
}
export async function chase(req, res) {
  const o = await load(req); await mayI(req, o, 'ask', 'There is nothing to ask the supplier now');
  if (req.data.phone && o.supplier) await Supplier.updateOne({ _id: o.supplier }, { phone: req.data.phone });
  o.hold.chasedAt = new Date();
  step(o, 'chased', req.user);
  await o.save();
  await finish(req, res, o, `Asked the supplier about order ${o.number}`, { tell: await people(o, 'manager', 'owner') });
}
