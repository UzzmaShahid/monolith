import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Company, User, Invite, Invoice } from '../models/people.js';
import { Project, File } from '../models/work.js';
import { PLANS, STAFF, GRACE_DAYS } from '../config.js';
import { record } from './audit.js';
import { planLimit } from '../errors.js';
import { notify, notifyAdmins } from '../realtime.js';

/*
  Test payment gateway. No real card is ever asked for and no real money moves.
  To take real payments, replace this one function with a call to a payment provider.
*/
export const gateway = {
  async charge({ token }) {
    if (token === 'test_ok') return { ok: true, reference: 'test_' + crypto.randomBytes(6).toString('hex') };
    return { ok: false, reason: 'Card declined' };
  },
};

const addMonth = (d) => { const x = new Date(d); const day = x.getDate(); x.setMonth(x.getMonth() + 1); if (x.getDate() !== day) x.setDate(0); return x; };

export async function usage(company) {
  const [projects, staff, invited, files] = await Promise.all([
    Project.countDocuments({ company, status: 'active' }),
    User.countDocuments({ company, active: true, role: { $in: STAFF } }),
    Invite.countDocuments({ company, acceptedAt: null, expiresAt: { $gt: new Date() }, role: { $in: STAFF } }),
    File.aggregate([{ $match: { company: new mongoose.Types.ObjectId(String(company)) } }, { $group: { _id: null, bytes: { $sum: '$size' } } }]),
  ]);
  return { projects, staff, invited, storageBytes: files[0]?.bytes || 0 };
}

export async function assertRoom(company, what, extra = 1) {
  const plan = PLANS[company.plan];
  const u = await usage(company._id);
  if (what === 'projects' && plan.projects !== null && u.projects + extra > plan.projects) throw planLimit(`The ${plan.name} plan has room for ${plan.projects} active project${plan.projects === 1 ? '' : 's'}.`);
  if (what === 'staff' && plan.staff !== null && u.staff + u.invited + extra > plan.staff) throw planLimit(`The ${plan.name} plan has room for ${plan.staff} staff.`);
  if (what === 'storage' && u.storageBytes + extra > plan.storageGb * 1024 ** 3) throw planLimit(`Your ${plan.storageGb} GB of storage is full.`);
}

export async function fits(company, planId) {
  const p = PLANS[planId], u = await usage(company._id);
  return (p.projects === null || u.projects <= p.projects) && (p.staff === null || u.staff + u.invited <= p.staff) && u.storageBytes <= p.storageGb * 1024 ** 3;
}

export async function chargeFor(company, planId, token, start = new Date()) {
  const plan = PLANS[planId];
  const result = await gateway.charge({ amount: plan.price, token });
  const end = addMonth(start);
  await Invoice.create({
    company: company._id, number: 'T-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase(),
    plan: planId, amount: plan.price, status: result.ok ? 'paid' : 'failed', periodStart: start, periodEnd: end, paidAt: result.ok ? new Date() : undefined,
  });
  if (result.ok) {
    await Company.updateOne({ _id: company._id }, { $set: { plan: planId, status: 'active', periodEnd: end, paymentToken: token, cancelAtPeriodEnd: false }, $unset: { pastDueSince: 1 } });
  }
  await notifyAdmins(result.ok ? `${company.name} paid Rs ${plan.price.toLocaleString('en-US')} for ${plan.name}` : `${company.name}: payment failed, Rs ${plan.price.toLocaleString('en-US')} for ${plan.name}`);
  return result;
}

/* Runs every hour. The lock lets several servers run it without charging anyone twice. */
export async function runRenewals(now = new Date()) {
  let handled = 0;
  for (;;) { // three days before a free trial ends, once
    const c = await Company.findOneAndUpdate({ status: 'trialing', trialWarned: { $ne: true }, trialEndsAt: { $gt: now, $lt: new Date(+now + 3 * 86400000) } }, { trialWarned: true });
    if (!c) break;
    await notifyAdmins(`${c.name}: the free trial ends in 3 days`);
    await notify((await User.find({ company: c._id, role: 'owner', active: true }).select('_id').lean()).map((u) => u._id), 'Your free trial ends in 3 days', '/app/billing');
  }
  for (;;) {
    const c = await Company.findOneAndUpdate({
      $and: [
        { $or: [{ renewLockUntil: null }, { renewLockUntil: { $lt: now } }] },
        { $or: [
          { status: 'trialing', trialEndsAt: { $lt: now } },
          { status: 'active', periodEnd: { $lt: now } },
          { status: 'past_due', pastDueSince: { $lt: new Date(+now - GRACE_DAYS * 86400000) } },
        ] },
      ],
    }, { renewLockUntil: new Date(+now + 10 * 60000) }, { returnDocument: 'after' }).select('+paymentToken');
    if (!c) return handled;
    handled++;
    const say = (action, text) => record(null, action, text, { company: c._id });
    if (c.status === 'trialing' || c.status === 'past_due') {
      await Company.updateOne({ _id: c._id }, { status: 'suspended' });
      await say('billing', c.status === 'trialing' ? 'Free trial ended' : 'Paused after a missed payment');
      await notifyAdmins(`${c.name}: ${c.status === 'trialing' ? 'the free trial ended without a plan' : 'paused after a missed payment'}`);
    } else if (c.cancelAtPeriodEnd) {
      await Company.updateOne({ _id: c._id }, { status: 'cancelled' });
      await say('billing', 'Subscription ended');
      await notifyAdmins(`${c.name} left`);
    } else {
      const r = await chargeFor(c, c.plan, c.paymentToken, now - c.periodEnd > 27 * 86400000 ? now : c.periodEnd);
      if (!r.ok) await Company.updateOne({ _id: c._id }, { status: 'past_due', pastDueSince: now });
      await say('billing', r.ok ? `Paid for the ${PLANS[c.plan].name} plan` : 'Payment failed');
    }
    await Company.updateOne({ _id: c._id }, { $unset: { renewLockUntil: 1 } });
  }
}
