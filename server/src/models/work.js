import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const id = Schema.Types.ObjectId;
const tenant = { company: { type: id, ref: 'Company', required: true, index: true } };
const rupees = { type: Number, min: 0, default: 0, validate: Number.isInteger };
export const CATEGORIES = ['materials', 'labour', 'subcontractors', 'equipment'];

const projectSchema = new Schema({
  ...tenant,
  name: { type: String, required: true, trim: true },
  location: { type: String, trim: true, default: '' },
  handover: Date,
  status: { type: String, enum: ['active', 'finished'], default: 'active' },
  budget: { materials: rupees, labour: rupees, subcontractors: rupees, equipment: rupees },
  stages: [{ name: { type: String, required: true }, status: { type: String, enum: ['todo', 'doing', 'done'], default: 'todo' } }],
  members: [{ type: id, ref: 'User' }], // everyone except owners, who see every project
}, { timestamps: true, optimisticConcurrency: true });

const taskSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  stage: { type: id, required: true },
  title: { type: String, required: true, trim: true },
  assignee: { type: id, ref: 'User' },
  due: Date,
  done: { type: Boolean, default: false },
  doneAt: Date,
}, { timestamps: true });

const siteLogSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  author: { type: id, ref: 'User', required: true },
  kind: { type: String, enum: ['log', 'problem'], default: 'log' },
  note: { type: String, required: true, trim: true },
  workers: { type: Number, min: 0 },
  weather: { type: String, enum: ['clear', 'hot', 'rain', 'fog', 'wind'] },
  photos: [{ type: id, ref: 'File' }],
  resolvedAt: Date,
}, { timestamps: true });

const supplierSchema = new Schema({
  ...tenant,
  name: { type: String, required: true, trim: true },
  phone: { type: String, trim: true, default: '' },
}, { timestamps: true });
supplierSchema.index({ company: 1, name: 1 }, { unique: true });

/*
  An order moves one way:
  requested -> checked -> approved -> counted -> ready or held -> paid
  "held" means the three numbers (ordered, counted, billed) do not agree yet.
  If only a part is paid, the order goes back to approved and waits for the rest.
*/
export const ORDER_STATUS = ['requested', 'checked', 'approved', 'counted', 'held', 'ready', 'paid', 'rejected', 'cancelled'];
const orderSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  number: { type: Number, required: true },
  item: { type: String, required: true, trim: true },
  itemKey: { type: String, required: true },
  unit: { type: String, required: true, trim: true },
  qty: { type: Number, required: true, min: 0 },
  category: { type: String, enum: ['materials', 'equipment'], default: 'materials' },
  neededBy: Date,
  note: { type: String, trim: true, default: '' },
  status: { type: String, enum: ORDER_STATUS, default: 'requested' },
  supplier: { type: id, ref: 'Supplier' },
  rate: { type: Number, min: 0 },
  amount: rupees,
  counts: [{ qty: Number, by: { type: id, ref: 'User' }, at: Date, photos: [{ type: id, ref: 'File' }], note: String }],
  countedQty: { type: Number, default: 0 },
  extraKept: { type: Number, default: 0, min: 0 }, // came without being ordered, and the owner said keep it
  bill: { qty: Number, rate: Number, amount: Number, reference: String, photo: { type: id, ref: 'File' }, by: { type: id, ref: 'User' }, at: Date },
  hold: { missing: Number, extraRate: Number, chasedAt: Date },
  paidQty: { type: Number, default: 0 },
  payments: [{ qty: Number, rate: Number, amount: Number, billQty: Number, reference: String, photo: { type: id, ref: 'File' }, by: { type: id, ref: 'User' }, at: Date }], // one for each bill that was paid
  paidAmount: rupees,
  saved: rupees,
  steps: [{ status: String, by: { type: id, ref: 'User' }, at: Date, text: String }],
}, { timestamps: true, optimisticConcurrency: true });
orderSchema.index({ company: 1, number: 1 }, { unique: true });
orderSchema.index({ company: 1, itemKey: 1, createdAt: -1 });
orderSchema.index({ company: 1, status: 1 });

const claimSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  by: { type: id, ref: 'User', required: true },
  title: { type: String, required: true, trim: true },
  amount: { ...rupees, required: true, min: 1 },
  photos: [{ type: id, ref: 'File' }],
  status: { type: String, enum: ['submitted', 'checked', 'approved', 'paid', 'rejected'], default: 'submitted' },
  steps: [{ status: String, by: { type: id, ref: 'User' }, at: Date, text: String }],
}, { timestamps: true, optimisticConcurrency: true });

const expenseSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  category: { type: String, enum: ['labour', 'equipment'], required: true },
  title: { type: String, required: true, trim: true },
  amount: { ...rupees, required: true, min: 1 },
  by: { type: id, ref: 'User', required: true },
  status: { type: String, enum: ['waiting', 'approved', 'rejected'], default: 'approved' }, // a manager's cost waits for the owner
}, { timestamps: true, optimisticConcurrency: true });

/* The price agreed with a subcontractor for one site. Their claims can never add up to more. */
const contractSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true },
  user: { type: id, ref: 'User', required: true },
  title: { type: String, required: true, trim: true },
  amount: { ...rupees, required: true, min: 1 },
  claimed: rupees, // every claim that was not rejected
}, { timestamps: true });
contractSchema.index({ project: 1, user: 1 }, { unique: true });

const documentSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  name: { type: String, required: true, trim: true },
  file: { type: id, ref: 'File', required: true },
  see: { type: String, enum: ['office', 'team', 'everyone'] }, // older documents have only "shared"
  shared: { type: Boolean, default: false },
  by: { type: id, ref: 'User', required: true },
}, { timestamps: true });

const updateSchema = new Schema({
  ...tenant,
  project: { type: id, ref: 'Project', required: true, index: true },
  text: { type: String, required: true, trim: true },
  photos: [{ type: id, ref: 'File' }],
  by: { type: id, ref: 'User', required: true },
  seenBy: [{ type: id, ref: 'User' }],
}, { timestamps: true });

const fileSchema = new Schema({
  ...tenant,
  by: { type: id, ref: 'User', required: true },
  name: String,
  type: { type: String, required: true },
  size: { type: Number, required: true },
  blob: { type: id, required: true },
  project: { type: id, ref: 'Project' }, // set when the file is attached to something
  shared: { type: Boolean, default: false }, // clients may open it
  office: { type: Boolean, default: false }, // only the owner and managers may open it
}, { timestamps: true });

const auditSchema = new Schema({
  ...tenant,
  seq: { type: Number, required: true },
  actor: { type: id, ref: 'User' },
  actorName: { type: String, required: true },
  action: { type: String, required: true },
  text: { type: String, required: true },
  project: { type: id, ref: 'Project' },
  link: String,
  at: { type: Date, required: true },
  prevHash: { type: String, default: '' },
  hash: { type: String, required: true },
});
auditSchema.index({ company: 1, seq: 1 }, { unique: true });
const refuse = function () { throw new Error('Audit history cannot be changed'); };
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) auditSchema.pre(op, refuse);
auditSchema.pre('save', function () { if (!this.isNew) refuse(); });

export const Project = model('Project', projectSchema);
export const Task = model('Task', taskSchema);
export const SiteLog = model('SiteLog', siteLogSchema);
export const Supplier = model('Supplier', supplierSchema);
export const Order = model('Order', orderSchema);
export const Claim = model('Claim', claimSchema);
export const Expense = model('Expense', expenseSchema);
export const Contract = model('Contract', contractSchema);
export const Document = model('Document', documentSchema);
export const Update = model('Update', updateSchema);
export const File = model('File', fileSchema);
export const Audit = model('Audit', auditSchema);
