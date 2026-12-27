/* Fills an empty database with a sample company. Run: npm run seed   (npm run reset wipes the database first) */
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config, PLANS } from './config.js';
import { Company, User, Invoice } from './models/people.js';
import { Project, Task, SiteLog, Supplier, Order, Claim, Expense, Contract, Update } from './models/work.js';
import { record } from './services/audit.js';
import { matchOrder } from './services/match.js';
import { notify } from './realtime.js';

await mongoose.connect(config.mongoUrl);
if (process.argv.includes('--reset')) for (const c of await mongoose.connection.db.collections()) await c.deleteMany({});
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
if (await User.exists({})) { console.log('This database already has people in it. Nothing was changed.\nTo wipe it and start again: npm run reset'); await mongoose.disconnect(); process.exit(0); }

const PASSWORD = 'demo1234';
const passwordHash = await bcrypt.hash(PASSWORD, 10);
const DAY = 86400000, now = Date.now();
const ago = (d, h = 0) => new Date(now - d * DAY - h * 3600000);
const ahead = (d) => new Date(now + d * DAY);

// ---- customers of the platform
const month = (back) => { const d = new Date(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - back); d.setUTCHours(8); return d; };
const customers = [['Indus Homes', 'site', 4], ['Khan Builders', 'firm', 3], ['Ravi Constructions', 'group', 2], ['Chenab Contractors', 'firm', 1, 'late'], ['Margalla Developers', 'group', 0], ['Bolan Works', 'firm', null]];
let n = 1000; const made = {};
for (const [name, plan, since, late] of customers) {
  const c = made[name] = await Company.create({
    name, plan, status: since === null ? 'trialing' : late ? 'past_due' : 'active', trialEndsAt: since === null ? ahead(9) : ago(60),
    periodEnd: since === null ? undefined : ahead(21), pastDueSince: late ? ago(2) : undefined, paymentToken: late ? 'test_declined' : 'test_ok', managerLimit: name === 'Khan Builders' ? 50000 : 0, createdAt: since === null ? ago(5) : month(since),
  });
  if (since !== null) for (let b = since; b >= 0; b--) {
    const at = new Date(Math.min(+month(b), now)), failed = late && b === 0;
    await Invoice.create({ company: c._id, number: 'T-' + ++n, plan, amount: PLANS[plan].price, status: failed ? 'failed' : 'paid', periodStart: at, periodEnd: new Date(+at + 30 * DAY), paidAt: failed ? undefined : at, createdAt: at });
  }
  if (name !== 'Khan Builders') await User.create({ company: c._id, name: name + ' owner', email: `${name.split(' ')[0].toLowerCase()}.owner@sample.monolith.test`, passwordHash, role: 'owner' });
}
for (const [name, count] of [['Indus Homes', 1], ['Ravi Constructions', 11], ['Chenab Contractors', 4], ['Margalla Developers', 8], ['Bolan Works', 2]])
  for (let i = 1; i <= count; i++) await Project.create({ company: made[name]._id, name: `Site ${i}`, stages: [] });
await User.create({ name: 'Platform admin', email: 'admin@demo.monolith.test', passwordHash, role: 'platform_admin' });

// ---- Khan Builders
const co = made['Khan Builders'], company = co._id;
const person = (name, role, email) => User.create({ company, name, role, email: email || `${name.toLowerCase()}@sample.monolith.test`, passwordHash });
const owner = await person('Uzma Khan', 'owner', 'owner@demo.monolith.test');
const hamza = await person('Hamza', 'manager', 'manager@demo.monolith.test');
const bilal = await person('Bilal', 'engineer', 'engineer@demo.monolith.test');
const adeel = await person('Adeel', 'engineer'), sana = await person('Sana', 'engineer');
const noor = await person('Noor Electric', 'subcontractor', 'subcontractor@demo.monolith.test');
const client = await person('Mr Ahmed', 'client', 'client@demo.monolith.test');
const M = 1e6, st = (names, done, doing = []) => names.map((name, i) => ({ name, status: i < done ? 'done' : doing.includes(name) ? 'doing' : 'todo' }));
const project = (d) => Project.create({ company, ...d });
const gulberg = await project({ name: 'Gulberg Heights', location: 'Gulberg, Lahore', handover: ahead(186), createdAt: ago(170), budget: { materials: 40 * M, labour: 22 * M, subcontractors: 15 * M, equipment: 7 * M }, members: [hamza, bilal, noor, client],
  stages: st(['Foundation', 'Ground floor', 'Floor 1', 'Floor 2', 'Floor 3', 'Floor 4', 'Floor 5', 'Finishing'], 4, ['Floor 3', 'Floor 4']) });
const johar = await project({ name: 'Johar Clinic', location: 'Johar Town, Lahore', handover: ahead(40), createdAt: ago(165), budget: { materials: 24 * M, labour: 12 * M, subcontractors: 8.5 * M, equipment: 1.5 * M }, members: [hamza, adeel, noor],
  stages: st(['Foundation', 'Ground floor', 'Floor 1', 'Floor 2', 'Finishing'], 4, ['Finishing']) });
const dha = await project({ name: 'DHA Villa 14', location: 'DHA Phase 6, Lahore', handover: ahead(240), createdAt: ago(90), budget: { materials: 16 * M, labour: 9 * M, subcontractors: 5 * M, equipment: 2 * M }, members: [hamza, sana],
  stages: st(['Foundation', 'Ground floor', 'Floor 1', 'Roof', 'Finishing'], 2, ['Floor 1']) });

const sup = {}; for (const [k, name, phone] of [['ravi', 'Ravi Bricks', '0300 0000001'], ['pak', 'Pak Cement House', '0300 0000002'], ['steel', 'Lahore Steel', '0300 0000003'], ['shah', 'Shah Tiles', '0300 0000004'], ['hire', 'City Machine Hire', '0300 0000005']]) sup[k] = await Supplier.create({ company, name, phone });
let number = 100;
async function order(project, item, unit, qty, rate, supplier, who, day, state, o = {}) {
  const at = (d, h = 0) => ago(Math.max(day - d, 0), h), steps = [{ status: 'requested', by: who, at: at(0, 5) }];
  const doc = { company, project, number: ++number, item, itemKey: item.toLowerCase(), unit, qty, category: o.category || 'materials', status: state, neededBy: o.neededBy, createdAt: at(0, 5), steps };
  if (state !== 'requested') { Object.assign(doc, { rate, supplier, amount: Math.round(rate * qty) }); steps.push({ status: 'checked', by: hamza, at: at(0, 3) }); }
  if (!['requested', 'checked'].includes(state)) steps.push({ status: 'approved', by: owner, at: at(1, 2) });
  if (['counted', 'held', 'ready', 'paid'].includes(state)) {
    const got = o.got ?? qty;
    doc.counts = [{ qty: got, by: who, at: at(3, 6), note: o.note || '' }]; doc.countedQty = got; steps.push({ status: 'counted', by: who, at: at(3, 6), text: `${got.toLocaleString('en-US')} ${unit}` });
    if (state !== 'counted') {
      const br = o.billRate || rate; doc.bill = { qty, rate: br, amount: Math.round(qty * br), by: hamza, at: at(4, 1), reference: `B-${number}` };
      steps.push({ status: 'billed', by: hamza, at: at(4, 1), text: `${qty.toLocaleString('en-US')} ${unit}` });
      const m = matchOrder(doc); if (!m.ok) doc.hold = { missing: m.missing, extraRate: m.extraRate };
      if (state === 'paid') { Object.assign(doc, { paidQty: m.payQty, paidAmount: m.payAmount, saved: m.saved }); steps.push({ status: 'paid', by: owner, at: at(5, 1), text: `${m.payQty.toLocaleString('en-US')} ${unit}` }); }
    }
  }
  return Order.create(doc);
}
await order(gulberg, 'Steel bars', 'tonnes', 62, 250000, sup.steel, bilal, 150, 'paid');
await order(johar, 'Steel bars', 'tonnes', 48, 249000, sup.steel, adeel, 145, 'paid');
await order(gulberg, 'Cement', 'bags', 6000, 1380, sup.pak, bilal, 120, 'paid');
await order(johar, 'Cement', 'bags', 4500, 1385, sup.pak, adeel, 110, 'paid', { got: 4460 });
await order(dha, 'Steel bars', 'tonnes', 18, 250000, sup.steel, sana, 70, 'paid');
await order(gulberg, 'Bricks', 'pieces', 180000, 17.5, sup.ravi, bilal, 66, 'paid', { got: 177500 });
await order(johar, 'Floor tiles', 'boxes', 1500, 2700, sup.shah, adeel, 50, 'paid');
await order(dha, 'Cement', 'bags', 1900, 1400, sup.pak, sana, 45, 'paid');
await order(gulberg, 'Tower crane, monthly', 'months', 2, 800000, sup.hire, bilal, 60, 'paid', { category: 'equipment' });
await order(johar, 'Lift hire', 'months', 3, 480000, sup.hire, adeel, 60, 'paid', { category: 'equipment' });
await order(dha, 'Mixer hire', 'months', 2, 250000, sup.hire, sana, 40, 'paid', { category: 'equipment' });
await order(gulberg, 'Cement', 'bags', 1000, 1400, sup.pak, bilal, 22, 'paid');
await order(gulberg, 'Sand', 'truckloads', 12, 38000, sup.pak, bilal, 20, 'paid', { got: 11 });
await order(johar, 'Bricks', 'pieces', 20000, 18, sup.ravi, adeel, 18, 'paid');
await order(gulberg, 'Floor tiles', 'boxes', 300, 2750, sup.shah, bilal, 4, 'approved', { neededBy: ago(0) });
await order(dha, 'Gravel', 'truckloads', 10, 42000, sup.pak, sana, 9, 'ready');
await order(gulberg, 'Binding wire', 'kg', 200, 340, sup.steel, bilal, 1, 'requested', { neededBy: ahead(4) });
const bricks = await order(johar, 'Bricks', 'pieces', 10000, 18, sup.ravi, adeel, 8, 'held', { got: 9200, note: 'Two pallets not on the truck' });
await order(gulberg, 'Cement', 'bags', 400, 1450, sup.pak, bilal, 1, 'checked', { neededBy: ahead(3) });
await order(dha, 'Steel bars', 'tonnes', 8, 250000, sup.steel, sana, 1, 'checked', { neededBy: ahead(6) });
await Company.updateOne({ _id: company }, { orderCounter: number });

for (const [p, amount] of [[gulberg, 14.1], [johar, 11.6], [dha, 3.4]]) for (let i = 4; i >= 1; i--) await Expense.create({ company, project: p, category: 'labour', title: 'Wages', amount: Math.round((amount * M) / 4), by: hamza, createdAt: ago(i * 25) });
const claim = (p, title, amount, status, d) => Claim.create({ company, project: p, by: noor, title, amount: Math.round(amount * M), status, createdAt: ago(d), steps: [{ status: 'submitted', by: noor, at: ago(d) }] });
const agree = (p, title, amount, claimed) => Contract.create({ company, project: p, user: noor, title, amount: amount * M, claimed: claimed * M });
await agree(gulberg, 'All electrical work', 9, 6.9); await agree(johar, 'All electrical work', 8.45, 8.45);
await Expense.create({ company, project: gulberg, category: 'labour', title: 'Wages, this week', amount: 238000, by: hamza, status: 'waiting', createdAt: ago(0, 4) });
await claim(gulberg, 'Wiring, lower floors', 6.9, 'paid', 40); await claim(johar, 'Electrical work, part 1', 4, 'paid', 80); await claim(johar, 'Electrical work, part 2', 3.2, 'paid', 35);
await claim(johar, 'Electrical work, part 3', 1.25, 'checked', 1);
await claim(dha, 'Underground pipes', 1.7, 'paid', 30);

const task = (p, stage, title, assignee, due, done = false) => Task.create({ company, project: p, stage: p.stages.find((s) => s.name === stage)._id, title, assignee, due, done, doneAt: done ? ago(0, 2) : undefined });
await task(gulberg, 'Floor 4', 'Fix slab shuttering', bilal, ago(0), true); await task(gulberg, 'Floor 4', 'Place steel mesh', bilal, ahead(2)); await task(gulberg, 'Floor 4', 'Pour the slab', bilal, ahead(3));
await task(gulberg, 'Floor 3', 'Finish plumbing', hamza, ahead(10)); await task(gulberg, 'Floor 5', 'Order window frames', hamza, ahead(7));
await task(johar, 'Finishing', 'Lay floor tiles', adeel, ahead(5)); await task(dha, 'Floor 1', 'Raise columns', sana, ahead(4));
await SiteLog.create({ company, project: gulberg, author: bilal, note: 'Shuttering finished on floor 4.', workers: 34, weather: 'clear', createdAt: ago(0, 1) });
await SiteLog.create({ company, project: johar, author: adeel, kind: 'problem', note: 'Water pump is not working.', createdAt: ago(0, 6) });
await Update.create({ company, project: gulberg, text: 'Floor 2 is complete. The floor 4 slab is next.', by: hamza, createdAt: ago(2) });

for (const [who, action, text, h, p, link] of [
  [owner, 'company', 'Started Khan Builders', 24 * 170], [owner, 'project', 'Started Gulberg Heights', 24 * 170, gulberg], [adeel, 'order', 'Asked for Bricks, 10,000 pieces', 24 * 8, johar], [hamza, 'order', 'Checked Bricks, 10,000 pieces', 24 * 8 - 2, johar], [owner, 'order', 'Approved Bricks, 10,000 pieces', 24 * 7, johar],
  [adeel, 'order', 'Counted 9,200 pieces of Bricks', 24 * 5, johar], [hamza, 'order', 'Bill added for Bricks, 10,000 pieces', 24 * 4, johar], [sana, 'order', 'Asked for Steel bars, 8 tonnes', 26, dha], [bilal, 'order', 'Asked for Cement, 400 bags', 25, gulberg], [adeel, 'log', 'Reported a problem at Johar Clinic', 6, johar], [bilal, 'log', 'Added the log for Gulberg Heights', 1, gulberg],
]) await record(who, action, text, { at: ago(0, h), project: p?._id, link: link || (action === 'order' && p === johar ? `/app/orders/${bricks._id}` : p ? `/app/projects/${p._id}` : undefined) });
await notify([owner._id, hamza._id], '800 pieces missing, payment on hold: Bricks', `/app/orders/${bricks._id}`);

console.log(`Sample company ready. Password for every sample account: ${PASSWORD}
  owner@demo.monolith.test  manager@demo.monolith.test  engineer@demo.monolith.test
  subcontractor@demo.monolith.test  client@demo.monolith.test  admin@demo.monolith.test`);
await mongoose.disconnect();
