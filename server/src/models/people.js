import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const id = Schema.Types.ObjectId;

const companySchema = new Schema({
  name: { type: String, required: true, trim: true },
  plan: { type: String, enum: ['site', 'firm', 'group'], default: 'firm' },
  status: { type: String, enum: ['trialing', 'active', 'past_due', 'suspended', 'cancelled'], default: 'trialing', index: true },
  trialEndsAt: Date,
  trialWarned: Boolean,
  periodEnd: Date,
  pastDueSince: Date,
  cancelAtPeriodEnd: { type: Boolean, default: false },
  paymentToken: { type: String, select: false },
  renewLockUntil: Date,
  managerLimit: { type: Number, default: 0, min: 0 }, // orders up to this amount need no owner
  orderCounter: { type: Number, default: 100 },
  auditSeq: { type: Number, default: 0 },
  auditHash: { type: String, default: '' },
}, { timestamps: true });

const userSchema = new Schema({
  company: { type: id, ref: 'Company', index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['platform_admin', 'owner', 'manager', 'engineer', 'subcontractor', 'client'], required: true },
  active: { type: Boolean, default: true },
  language: { type: String, enum: ['en', 'ur'], default: 'en' },
  tokenVersion: { type: Number, default: 0 },
  resetHash: { type: String, select: false },
  resetExpires: { type: Date, select: false },
}, { timestamps: true });

const inviteSchema = new Schema({
  company: { type: id, ref: 'Company', required: true, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ['manager', 'engineer', 'subcontractor', 'client'], required: true },
  projects: [{ type: id, ref: 'Project' }],
  tokenHash: { type: String, required: true, unique: true },
  invitedBy: { type: id, ref: 'User' },
  expiresAt: { type: Date, required: true },
  acceptedAt: Date,
}, { timestamps: true });

const invoiceSchema = new Schema({
  company: { type: id, ref: 'Company', required: true, index: true },
  number: { type: String, required: true, unique: true },
  plan: { type: String, required: true },
  amount: { type: Number, required: true },
  status: { type: String, enum: ['paid', 'failed'], required: true },
  periodStart: Date,
  periodEnd: Date,
  paidAt: Date,
}, { timestamps: true });

const notificationSchema = new Schema({
  user: { type: id, ref: 'User', required: true, index: true },
  text: { type: String, required: true },
  link: String,
  read: { type: Boolean, default: false },
}, { timestamps: true });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 60 });

export const Company = model('Company', companySchema);
export const User = model('User', userSchema);
export const Invite = model('Invite', inviteSchema);
export const Invoice = model('Invoice', invoiceSchema);
export const Notification = model('Notification', notificationSchema);
