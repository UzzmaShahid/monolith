import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, Company, Invite, Notification } from '../models/people.js';
import { Project } from '../models/work.js';
import { config, TRIAL_DAYS, STAFF } from '../config.js';
import { ApiError, bad, notFound } from '../errors.js';
import { setSession, signSession, COOKIE } from '../middleware/index.js';
import { record } from '../services/audit.js';
import { assertRoom } from '../services/billing.js';
import { sendMail, mailReady } from '../services/mail.js';
import { changed, notifyAdmins } from '../realtime.js';
import { isPerson } from '../schemas.js';

export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const dummy = bcrypt.hashSync('nobody-has-this-password', 10);
const hash = (p) => bcrypt.hash(p, 10);

export const view = (u, c) => ({
  id: u._id, name: u.name, email: u.email, role: u.role, language: u.language,
  company: c ? { id: c._id, name: c.name, plan: c.plan, status: c.status, trialEndsAt: c.trialEndsAt, managerLimit: c.managerLimit } : null,
});
async function welcome(req, res, user, status = 200) {
  setSession(res, user);
  const company = user.company ? await Company.findById(user.company) : null;
  // Tools like Postman can ask for the token itself. Browsers only ever get the protected cookie.
  res.status(status).json({ user: view(user, company), ...(req.get('x-client') === 'api' ? { token: signSession(user) } : {}) });
}

export async function signup(req, res) {
  const d = req.data;
  if (await User.exists({ email: d.email })) throw new ApiError(409, 'EXISTS', 'This email already has an account');
  const company = await Company.create({ name: d.company, plan: d.plan, trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86400000) });
  let user;
  try { user = await User.create({ company: company._id, name: d.name, email: d.email, passwordHash: await hash(d.password), role: 'owner' }); }
  catch (e) { await Company.deleteOne({ _id: company._id }); if (e.code === 11000) throw new ApiError(409, 'EXISTS', 'This email already has an account'); throw e; }
  await record(user, 'company', `Started ${company.name}`);
  await notifyAdmins(`New customer: ${company.name}, ${d.plan} plan, free trial`);
  await welcome(req, res, user, 201);
}

export async function login(req, res) {
  const user = await User.findOne({ email: req.data.email }).select('+passwordHash');
  const ok = await bcrypt.compare(req.data.password, user?.passwordHash || dummy);
  if (!user || !ok || !user.active) throw new ApiError(401, 'WRONG_LOGIN', 'Wrong email or password');
  await welcome(req, res, user);
}

export async function demo(req, res) {
  if (!config.demo) throw notFound();
  const user = await User.findOne({ email: `${req.data.role.replace('platform_', '')}@demo.monolith.test`, role: req.data.role, active: true });
  if (!user) throw notFound('Add the sample company first: npm run seed');
  await welcome(req, res, user);
}

export const options = (req, res) => res.json({ demo: config.demo, email: mailReady });
export function logout(req, res) { res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); }

export async function me(req, res) {
  const unread = await Notification.countDocuments({ user: req.user._id, read: false });
  res.json({ user: view(req.user, req.company), unread });
}
const staffName = (role, name) => { if (name && ['owner', 'manager', 'engineer', 'platform_admin'].includes(role) && !isPerson(name)) throw bad('Name: use letters only, like Ali Khan'); };
export async function editMe(req, res) { staffName(req.user.role, req.data.name); Object.assign(req.user, req.data); await req.user.save(); res.json({ user: view(req.user, req.company) }); }

export async function changePassword(req, res) {
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(req.data.current, user.passwordHash))) throw bad('Your current password is wrong', 'WRONG_PASSWORD');
  user.passwordHash = await hash(req.data.password);
  user.tokenVersion += 1; // logs out every other device
  await user.save();
  setSession(res, user);
  res.json({ ok: true });
}

export async function forgot(req, res) {
  if (!mailReady) throw new ApiError(503, 'NO_EMAIL', 'Email is not set up yet, so a link cannot be sent');
  const user = await User.findOne({ email: req.data.email, active: true });
  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    await User.updateOne({ _id: user._id }, { resetHash: sha(token), resetExpires: new Date(Date.now() + 3600000) });
    await sendMail(user.email, 'Reset your Monolith password', `Open this link within one hour:\n${config.origins[0]}/reset/${token}\n\nIf you did not ask for this, ignore this email.`);
  }
  res.json({ ok: true }); // the same answer either way, so nobody can test which emails exist
}
export async function reset(req, res) {
  const user = await User.findOneAndUpdate(
    { resetHash: sha(req.data.token), resetExpires: { $gt: new Date() }, active: true },
    { $set: { passwordHash: await hash(req.data.password) }, $unset: { resetHash: 1, resetExpires: 1 }, $inc: { tokenVersion: 1 } }, { returnDocument: 'after' });
  if (!user) throw bad('This link has expired. Ask for a new one.', 'EXPIRED');
  await welcome(req, res, user);
}

const openInvite = (token) => Invite.findOne({ tokenHash: sha(String(token)), acceptedAt: null, expiresAt: { $gt: new Date() } }).populate('company', 'name');
export async function readInvite(req, res) {
  const i = await openInvite(req.params.token);
  if (!i) throw notFound('This invite has expired. Ask for a new one.');
  res.json({ invite: { name: i.name, email: i.email, role: i.role, company: i.company.name } });
}
export async function acceptInvite(req, res) {
  const i = await openInvite(req.params.token);
  if (!i) throw notFound('This invite has expired. Ask for a new one.');
  if (await User.exists({ email: i.email })) throw new ApiError(409, 'EXISTS', 'This email already has an account');
  staffName(i.role, req.data.name);
  const company = await Company.findById(i.company._id);
  // The seat was already reserved when the invite was sent, so this checks the plan has not shrunk since.
  if (STAFF.includes(i.role)) await assertRoom(company, 'staff', 0);
  const passwordHash = await hash(req.data.password);
  const claimed = await Invite.findOneAndUpdate({ _id: i._id, acceptedAt: null }, { acceptedAt: new Date() });
  if (!claimed) throw notFound('This invite was already used');
  let user;
  try { user = await User.create({ company: company._id, name: req.data.name, email: i.email, role: i.role, passwordHash }); }
  catch (e) { await Invite.updateOne({ _id: i._id }, { $unset: { acceptedAt: 1 } }); throw e; }
  await Project.updateMany({ company: company._id, _id: { $in: i.projects } }, { $addToSet: { members: user._id } });
  await record(user, 'team', `${user.name} joined`);
  changed(company._id, 'team');
  await welcome(req, res, user, 201);
}

export function socketTicket(req, res) {
  res.json({ ticket: jwt.sign({ company: ['owner', 'manager', 'engineer', 'subcontractor', 'client'].includes(req.user.role) ? req.user.company : undefined }, config.jwtSecret, { subject: String(req.user._id), audience: 'socket', expiresIn: '1m' }) });
}
export async function notes(req, res) { res.json({ notes: await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(40).lean() }); }
export async function readNotes(req, res) { await Notification.updateMany({ user: req.user._id, read: false }, { read: true }); res.json({ ok: true }); }
