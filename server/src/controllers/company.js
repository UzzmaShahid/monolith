import crypto from 'node:crypto';
import { User, Invite, Company, Invoice } from '../models/people.js';
import { Project, Audit, Supplier } from '../models/work.js';
import { PLANS, STAFF, config } from '../config.js';
import { bad, conflict, forbidden, notFound, planLimit, ApiError } from '../errors.js';
import { record, verify } from '../services/audit.js';
import { assertRoom, usage, fits, chargeFor } from '../services/billing.js';
import { noTwin } from '../services/suppliers.js';
import { supplierRecords } from '../services/warnings.js';
import { sendMail } from '../services/mail.js';
import { sha } from './auth.js';
import { changed, notify, notifyAdmins } from '../realtime.js';

const mine = async (company, ids) => {
  const n = await Project.countDocuments({ company, _id: { $in: ids } });
  if (n !== new Set(ids).size) throw bad('Choose projects from the list');
};

export async function team(req, res) {
  const company = req.user.company;
  const [people, invites, projects] = await Promise.all([
    User.find({ company }).sort({ createdAt: 1 }).lean(),
    Invite.find({ company, acceptedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean(),
    Project.find({ company }).select('name members').lean(),
  ]);
  res.json({
    people: people.map((u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, active: u.active, projects: projects.filter((p) => u.role === 'owner' || p.members.some((m) => m.equals(u._id))).map((p) => ({ id: p._id, name: p.name })) })),
    invites: invites.map((i) => ({ id: i._id, name: i.name, email: i.email, role: i.role, expiresAt: i.expiresAt })),
  });
}

export async function invite(req, res) {
  const d = req.data;
  if (req.user.role === 'manager' && d.role === 'manager') throw forbidden('Only the owner can invite managers');
  if (await User.exists({ email: d.email })) throw conflict('This email already has an account', 'EXISTS');
  await mine(req.user.company, d.projects);
  if (req.user.role === 'manager' && d.projects.length && (await Project.countDocuments({ _id: { $in: d.projects }, members: req.user._id })) !== new Set(d.projects).size) throw forbidden('Choose from your own projects');
  await Invite.deleteMany({ company: req.user.company, email: d.email, acceptedAt: null });
  if (STAFF.includes(d.role)) await assertRoom(req.company, 'staff');
  const token = crypto.randomBytes(32).toString('hex');
  await Invite.create({ ...d, company: req.user.company, invitedBy: req.user._id, tokenHash: sha(token), expiresAt: new Date(Date.now() + 7 * 86400000) });
  const link = `${config.origins[0]}/invite/${token}`;
  const emailed = await sendMail(d.email, `Join ${req.company.name} on Monolith`, `${req.user.name} invited you. Open this link within 7 days:\n${link}`);
  await record(req.user, 'team', `Invited ${d.name} as ${d.role}`);
  changed(req.user.company, 'team');
  res.status(201).json({ link, emailed });
}
export async function cancelInvite(req, res) {
  const i = await Invite.findOneAndDelete({ _id: req.params.id, company: req.user.company, acceptedAt: null });
  if (!i) throw notFound();
  await record(req.user, 'team', `Cancelled the invite for ${i.name}`);
  res.json({ ok: true });
}

export async function editMember(req, res) {
  const u = await User.findOne({ _id: req.params.id, company: req.user.company });
  if (!u) throw notFound();
  if (u.role === 'owner') throw forbidden('The owner cannot be changed');
  const d = req.data;
  if (d.role && !STAFF.includes(u.role)) throw bad('This person cannot become staff. Invite them again.');
  if (d.active === true && !u.active && STAFF.includes(u.role)) await assertRoom(req.company, 'staff');
  if (d.projects) {
    await mine(req.user.company, d.projects);
    await Project.updateMany({ company: u.company, _id: { $nin: d.projects } }, { $pull: { members: u._id } });
    await Project.updateMany({ company: u.company, _id: { $in: d.projects } }, { $addToSet: { members: u._id } });
    await record(req.user, 'team', `Changed the projects of ${u.name}`);
  }
  if (d.role && d.role !== u.role) { u.role = d.role; await record(req.user, 'team', `Made ${u.name} ${d.role === 'engineer' ? 'an engineer' : 'a manager'}`); }
  if (d.active !== undefined && d.active !== u.active) {
    u.active = d.active; u.tokenVersion += 1;
    await record(req.user, 'team', `${d.active ? 'Brought back' : 'Removed'} ${u.name}`);
  }
  await u.save();
  changed(req.user.company, 'team');
  res.json({ ok: true });
}

export async function editCompany(req, res) {
  const before = req.company.managerLimit;
  Object.assign(req.company, req.data);
  await req.company.save();
  if (req.data.managerLimit !== undefined && before !== req.data.managerLimit) await record(req.user, 'company', `Managers can now approve up to Rs ${req.data.managerLimit.toLocaleString('en-US')}`);
  res.json({ ok: true });
}

export async function suppliers(req, res) {
  const list = await Supplier.find({ company: req.user.company }).sort({ name: 1 }).lean();
  const rec = await supplierRecords(req.user.company);
  res.json({ suppliers: list.map((s) => { const r = rec.get(String(s._id)); return { id: s._id, name: s.name, phone: s.phone, bills: r?.bills || 0, short: r?.short || 0, saved: r?.saved || 0 }; }) });
}

export async function addSupplier(req, res) {
  const { name, phone, sure } = req.data;
  await noTwin(req.user.company, name, sure);
  await Supplier.create({ company: req.user.company, name, phone });
  await record(req.user, 'supplier', `Added supplier ${name}`, { link: '/app/suppliers' });
  changed(req.user.company, 'suppliers');
  res.status(201).json({ ok: true });
}
export async function editSupplier(req, res) {
  const s = await Supplier.findOne({ _id: req.params.id, company: req.user.company });
  if (!s) throw notFound();
  const { name, phone, sure } = req.data, was = s.name;
  if (name !== was) await noTwin(req.user.company, name, sure, s._id);
  Object.assign(s, { name, phone });
  await s.save();
  await record(req.user, 'supplier', name !== was ? `Renamed supplier ${was} to ${name}` : `Changed the phone of ${name}`, { link: '/app/suppliers' });
  changed(req.user.company, 'suppliers');
  res.json({ ok: true });
}

export async function history(req, res) {
  const before = Number(req.query.before);
  const q = { company: req.user.company };
  if (Number.isFinite(before) && before > 0) q.seq = { $lt: before };
  const isId = (x) => typeof x === 'string' && /^[a-f\d]{24}$/i.test(x);
  if (isId(req.query.project)) q.project = req.query.project;
  if (isId(req.query.person)) q.actor = req.query.person;
  const rows = await Audit.find(q).sort({ seq: -1 }).limit(51).lean();
  res.json({ events: rows.slice(0, 50).map((r) => ({ id: r._id, seq: r.seq, who: r.actorName, text: r.text, action: r.action, link: r.link, at: r.at })), more: rows.length > 50 });
}
export async function verifyHistory(req, res) { res.json(await verify(req.user.company)); }

// ---- plan and billing
export async function billing(req, res) {
  const c = req.company;
  const [u, invoices] = await Promise.all([usage(c._id), Invoice.find({ company: c._id }).sort({ createdAt: -1 }).limit(24).lean()]);
  const plans = [];
  for (const [id, p] of Object.entries(PLANS)) plans.push({ id, ...p, fits: await fits(c, id), current: id === c.plan });
  res.json({
    plan: c.plan, status: c.status, trialEndsAt: c.trialEndsAt, periodEnd: c.periodEnd, cancelAtPeriodEnd: c.cancelAtPeriodEnd,
    usage: { projects: u.projects, staff: u.staff + u.invited, storageBytes: u.storageBytes }, plans,
    invoices: invoices.map((i) => ({ id: i._id, number: i.number, plan: PLANS[i.plan].name, amount: i.amount, status: i.status, at: i.createdAt })),
  });
}
export async function choosePlan(req, res) {
  const { plan, token } = req.data, c = req.company;
  if (c.status === 'active' && plan === c.plan && c.periodEnd > new Date()) throw conflict('You already have this plan');
  if (!(await fits(c, plan))) throw planLimit(`You use more than the ${PLANS[plan].name} plan allows`);
  // One charge at a time, even if the button is pressed twice.
  const now = new Date();
  const locked = await Company.findOneAndUpdate({ _id: c._id, $or: [{ renewLockUntil: null }, { renewLockUntil: { $lt: now } }] }, { renewLockUntil: new Date(+now + 60000) });
  if (!locked) throw conflict('A payment is already running');
  try {
    const r = await chargeFor(c, plan, token);
    await record(req.user, 'billing', r.ok ? `Paid for the ${PLANS[plan].name} plan` : 'Payment failed');
    if (r.ok && plan !== c.plan && c.periodEnd) await notifyAdmins(`${c.name} moved from ${PLANS[c.plan].name} to ${PLANS[plan].name}`);
    if (!r.ok) throw new ApiError(402, 'DECLINED', 'The payment was declined');
  } finally { await Company.updateOne({ _id: c._id }, { $unset: { renewLockUntil: 1 } }); }
  changed(c._id, 'billing');
  res.json({ ok: true });
}
export async function cancelPlan(req, res) {
  if (req.company.status !== 'active') throw conflict('There is no paid plan to cancel');
  req.company.cancelAtPeriodEnd = req.data.cancel;
  await req.company.save();
  await record(req.user, 'billing', req.data.cancel ? 'Cancelled the subscription' : 'Kept the subscription');
  await notifyAdmins(`${req.company.name} ${req.data.cancel ? 'cancelled its plan' : 'kept its plan after all'}`);
  res.json({ ok: true });
}

// ---- platform admin: sees customers and payments, never their projects
export async function adminOverview(req, res) {
  const since = new Date(); since.setUTCMonth(since.getUTCMonth() - 5, 1); since.setUTCHours(0, 0, 0, 0);
  const [companies, projects, staff, months, bosses] = await Promise.all([
    Company.find().sort({ createdAt: 1 }).lean(),
    Project.aggregate([{ $match: { status: 'active' } }, { $group: { _id: '$company', n: { $sum: 1 } } }]),
    User.aggregate([{ $match: { active: true, role: { $in: STAFF } } }, { $group: { _id: '$company', n: { $sum: 1 } } }]),
    Invoice.aggregate([{ $match: { status: 'paid', paidAt: { $gte: since } } }, { $group: { _id: { month: { $dateToString: { date: '$paidAt', format: '%Y-%m' } }, plan: '$plan' }, amount: { $sum: '$amount' } } }]),
    User.find({ role: 'owner' }).select('name email company').sort({ createdAt: 1 }).lean(),
  ]);
  const n = (rows, id) => rows.find((r) => r._id?.equals(id))?.n || 0;
  const list = companies.map((c) => ({ id: c._id, name: c.name, plan: c.plan, status: c.status, monthly: ['active', 'past_due'].includes(c.status) ? PLANS[c.plan].price : 0, projects: n(projects, c._id), staff: n(staff, c._id), trialEndsAt: c.trialEndsAt, joined: c.createdAt, owner: bosses.filter((b) => b.company?.equals(c._id)).map((b) => ({ name: b.name, email: b.email }))[0] }));
  const series = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(since); d.setUTCMonth(d.getUTCMonth() + i);
    const month = d.toISOString().slice(0, 7);
    series.push({ month, ...Object.fromEntries(Object.keys(PLANS).map((p) => [p, months.find((m) => m._id.month === month && m._id.plan === p)?.amount || 0])) });
  }
  res.json({ monthly: list.filter((c) => c.status === 'active').reduce((s, c) => s + c.monthly, 0), companies: list, months: series });
}
export async function adminRetry(req, res) {
  const c = await Company.findOne({ _id: req.params.id, status: 'past_due' }).select('+paymentToken');
  if (!c) throw conflict('Nothing to retry');
  const r = await chargeFor(c, c.plan, req.data.token);
  await record(null, 'billing', r.ok ? `Paid for the ${PLANS[c.plan].name} plan` : 'Payment failed', { company: c._id });
  if (!r.ok) throw new ApiError(402, 'DECLINED', 'The payment was declined');
  res.json({ ok: true });
}
export async function adminCompany(req, res) {
  const c = await Company.findById(req.params.id);
  if (!c) throw notFound();
  if (req.data.status === 'active' && !(c.periodEnd > new Date())) { c.status = 'trialing'; c.trialEndsAt = new Date(Date.now() + 7 * 86400000); } else c.status = req.data.status;
  await c.save();
  await record(null, 'billing', req.data.status === 'active' ? 'Account opened again by Monolith' : 'Account paused by Monolith', { company: c._id });
  const owner = await User.findOne({ company: c._id, role: 'owner' });
  await notify([owner?._id], req.data.status === 'active' ? 'Your account is open again' : 'Your account is paused', '/app/billing');
  res.json({ ok: true });
}
