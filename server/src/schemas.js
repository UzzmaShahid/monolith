import { z } from 'zod';
import { bad } from './errors.js';

export const UNITS = ['bags', 'kg', 'tonnes', 'pieces', 'boxes', 'truckloads', 'feet', 'square feet', 'cubic feet', 'metres', 'litres', 'rolls', 'sets', 'days', 'months'];
const WHOLE = ['bags', 'pieces', 'boxes', 'truckloads', 'rolls', 'sets']; // nobody can order half a brick
export function checkUnit(unit, qty, old) {
  if (!UNITS.includes(unit) && unit !== old) throw bad('Choose a unit from the list');
  if (WHOLE.includes(unit) && !Number.isInteger(qty)) throw bad(`Use a whole number of ${unit}`);
}
const DAY = 86400000;
/* Dates are compared with yesterday, because it may still be yesterday for the server. */
export function notPast(d, old) { if (d && +d < Date.now() - 2 * DAY && +d !== +(old || 0)) throw bad('That date has already passed'); }
const letters = (s) => (s.match(/\p{L}/gu) || []).length;
export const isPerson = (s) => letters(s) >= 2 && /^[\p{L}\p{M} .'’-]+$/u.test(s);
const text = (label, max = 120) => z.string({ error: `${label} is missing` }).trim().min(1, `${label} is missing`).max(max, `${label} is too long`);
// Must have at least one letter, so "123" or "..." is not a name.
const words = (label, max) => text(label, max).refine((s) => letters(s) > 0, `${label}: write it in words`);
const person = text('Name').refine(isPerson, 'Name: use letters only, like Ali Khan');
const says = (label, max = 300) => text(label, max).refine((s) => /[\p{L}\p{N}]/u.test(s), `${label}: write a few words`);
const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Choose one from the list');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date').transform((s) => new Date(s + 'T00:00:00.000Z')).refine((d) => !isNaN(d), 'Choose a date').refine((d) => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= new Date().getUTCFullYear() + 30, 'Check the year');
const rupees = (label) => z.number({ error: `${label} is missing` }).int(`${label} must be in whole rupees`).min(0, `${label} is too low`).max(1e12, `${label} is too high`);
const decimals = (n, d) => Math.abs(n * 10 ** d - Math.round(n * 10 ** d)) < 1e-3;
const qty = z.number({ error: 'How many?' }).positive('How many?').max(1e7, 'That is too many').refine((n) => decimals(n, 3), 'Use up to 3 numbers after the point');
const rate = z.number({ error: 'Price is missing' }).positive('Price is missing').max(1e10, 'Price is too high').refine((n) => decimals(n, 2), 'Price: use up to 2 numbers after the point');
const email = z.string({ error: 'Email is missing' }).trim().toLowerCase().pipe(z.email('Check the email address')).refine((s) => s.length <= 200, 'Check the email address');
const password = z.string({ error: 'Password is missing' }).min(8, 'Use 8 or more characters').max(72, 'Use up to 72 characters').refine((s) => /\p{L}/u.test(s) && /\d/.test(s), 'Use letters and at least one number');
const phone = z.string().trim().max(20, 'Check the phone number').refine((s) => !s || (/^\+?[\d\s-]+$/.test(s) && (/^0\d{9,10}$/.test(s.replace(/\D/g, '')) || /^\+?\d{11,15}$/.test(s.replace(/[\s-]/g, '')))), 'Check the phone number, like 0300 1234567');
const photos = z.array(oid).max(12, 'Up to 12 photos').default([]);
const supplier = { supplier: oid.optional(), supplierName: words('Supplier').optional(), newSupplier: z.boolean().default(false) };

export const signup = z.object({ company: words('Company name'), name: person, email, password, plan: z.enum(['site', 'firm', 'group']).default('firm') });
export const login = z.object({ email, password: z.string().min(1, 'Password is missing').max(200) });
export const demo = z.object({ role: z.enum(['owner', 'manager', 'engineer', 'subcontractor', 'client', 'platform_admin']) });
export const forgot = z.object({ email });
export const reset = z.object({ token: z.string().length(64, 'This link is not valid'), password });
export const accept = z.object({ name: words('Name'), password });
export const me = z.object({ name: words('Name').optional(), language: z.enum(['en', 'ur']).optional() });
export const changePassword = z.object({ current: z.string().min(1, 'Password is missing'), password });
export const invite = z.object({ name: words('Name'), email, role: z.enum(['manager', 'engineer', 'subcontractor', 'client']), projects: z.array(oid).max(200).default([]) }).refine((d) => !['manager', 'engineer'].includes(d.role) || isPerson(d.name), { message: 'Name: use letters only, like Ali Khan', path: ['name'] });
export const member = z.object({ active: z.boolean().optional(), role: z.enum(['manager', 'engineer']).optional(), projects: z.array(oid).max(200).optional() });
export const company = z.object({ name: words('Company name').optional(), managerLimit: rupees('Limit').optional() });

const budget = z.object({ materials: rupees('Materials'), labour: rupees('Labour'), subcontractors: rupees('Subcontractors'), equipment: rupees('Equipment') }).refine((b) => b.materials + b.labour + b.subcontractors + b.equipment > 0, 'Add a budget first');
export const project = z.object({ name: words('Project name'), location: z.string().trim().max(160).refine((s) => !s || letters(s) > 0, 'Where: write it in words').default(''), handover: day.optional(), budget, floors: z.number().int().min(1, 'At least 1 floor').max(120, 'Up to 120 floors').default(1) });
export const projectEdit = z.object({ name: words('Project name').optional(), location: z.string().trim().max(160).refine((s) => !s || letters(s) > 0, 'Where: write it in words').optional(), handover: day.optional(), budget: budget.optional(), status: z.enum(['active', 'finished']).optional(), members: z.array(oid).max(500).optional() });
export const stage = z.object({ status: z.enum(['todo', 'doing', 'done']) });
export const task = z.object({ stage: oid, title: words('Task', 200), assignee: oid.optional(), due: day.optional() });
export const taskEdit = z.object({ done: z.boolean().optional(), title: words('Task', 200).optional(), stage: oid.optional(), assignee: oid.nullable().optional(), due: day.nullable().optional() }).refine((d) => Object.keys(d).length, 'Nothing to change');
export const siteLog = z.object({ kind: z.enum(['log', 'problem']).default('log'), note: words('Note', 2000), workers: z.number().int().min(0).max(100000).optional(), weather: z.enum(['clear', 'hot', 'rain', 'fog', 'wind']).optional(), photos });
export const expense = z.object({ category: z.enum(['labour', 'equipment']), title: words('What for', 200), amount: rupees('Amount').min(1, 'Amount is missing') });
export const document = z.object({ name: says('Name', 200), file: oid, see: z.enum(['office', 'team', 'everyone']).default('office') });
export const documentEdit = z.object({ see: z.enum(['office', 'team', 'everyone']) });
export const supplierForm = z.object({ name: words('Supplier'), phone: phone.default(''), sure: z.boolean().default(false) });
export const update = z.object({ text: says('Message', 2000), photos });

export const order = z.object({
  project: oid, item: words('Material'), unit: text('Unit', 30), qty, category: z.enum(['materials', 'equipment']).default('materials'),
  neededBy: day.optional(), note: z.string().trim().max(500).default(''), rate: rate.optional(), ...supplier,
});
export const check = z.object({ rate, ...supplier }).refine((d) => d.supplier || d.supplierName, { message: 'Supplier is missing', path: ['supplierName'] });
// Only what was ordered. A changed price goes through "check" again.
export const orderEdit = z.object({ item: words('Material'), unit: text('Unit', 30), qty, neededBy: day.optional(), note: z.string().trim().max(500).default('') });
export const cancelOrder = z.object({ reason: says('Reason') });
export const fixCount = z.object({ total: z.number({ error: 'How many came?' }).min(0, 'How many came?').max(1e7, 'That is too many').refine((n) => decimals(n, 3), 'Use up to 3 numbers after the point'), reason: says('Reason'), photos });
export const floor = z.object({ name: says('Name', 60) });
export const contract = z.object({ user: oid, title: words('Work', 200), amount: rupees('Agreed price').min(1, 'Agreed price is missing'), evenIfOver: z.boolean().default(false) });
export const approve = z.object({ evenIfOver: z.boolean().default(false) });
export const reason = z.object({ reason: z.string().trim().max(300).default('') });
export const count = z.object({ qty, photos, note: z.string().trim().max(300).default('') });
export const bill = z.object({ qty, rate, reference: z.string().trim().max(60).default(''), photo: oid.optional(), because: z.enum(['typing', 'supplier']).optional(), sure: z.boolean().default(false) });
export const pay = z.object({ rest: z.enum(['wait', 'close']).optional() });
export const extra = z.object({ keep: z.boolean({ error: 'Choose keep or send back' }), evenIfOver: z.boolean().default(false) });
export const newPrice = z.object({ rate, reason: says('Reason'), evenIfOver: z.boolean().default(false) });
export const chase = z.object({ phone: phone.optional() });
export const claim = z.object({ project: oid, title: words('Work done', 200), amount: rupees('Amount').min(1, 'Amount is missing'), photos });

export const plan = z.object({ plan: z.enum(['site', 'firm', 'group']), token: z.enum(['test_ok', 'test_declined']).default('test_ok') });
export const token = z.object({ token: z.enum(['test_ok', 'test_declined']).default('test_ok') });
export const cancel = z.object({ cancel: z.boolean() });
export const adminCompany = z.object({ status: z.enum(['active', 'suspended']) });
