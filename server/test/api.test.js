process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'false';
const { test, before, after } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const request = (await import('supertest')).default;
const mongoose = (await import('mongoose')).default;
const { app } = await import('../src/app.js');
const { matchOrder } = await import('../src/services/match.js');
const { runRenewals } = await import('../src/services/billing.js');
const { record, verify } = await import('../src/services/audit.js');
const { Company, User, Invoice } = await import('../src/models/people.js');
const { Audit, Order } = await import('../src/models/work.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const nobody = '0123456789abcdef01234567';
let n = 0;

function as(agent) {
  const send = (m) => async (url, data, status) => {
    const r = await agent[m]('/api' + url).send(data);
    if (status) assert.equal(r.status, status, `${m} ${url}: ${r.status} ${JSON.stringify(r.body)}`);
    return r;
  };
  return {
    get: async (url, status = 200) => { const r = await agent.get('/api' + url); assert.equal(r.status, status, `get ${url}: ${r.status} ${JSON.stringify(r.body)}`); return r; },
    post: send('post'), patch: send('patch'), del: send('delete'),
    photo: async () => { const r = await agent.post('/api/files').attach('file', PNG, 'p.png'); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.file.id; },
  };
}
async function company(name, plan = 'firm') {
  const agent = request.agent(app);
  const email = `owner${++n}@x.test`;
  const r = await agent.post('/api/auth/signup').send({ company: name, name: 'Owner ' + name, email, password: 'password1', plan });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return Object.assign(as(agent), { email, companyId: r.body.user.company.id, agent });
}
async function join(owner, role, projects = []) {
  const email = `${role}${++n}@x.test`;
  const i = await owner.post('/invites', { name: 'New ' + role, email, role, projects }, 201);
  const token = i.body.link.split('/').pop();
  const agent = request.agent(app);
  const r = await agent.post('/api/invites/' + token).send({ name: 'New ' + role, password: 'password1' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return Object.assign(as(agent), { email, id: r.body.user.id, token, agent });
}
const budget = { materials: 1000000, labour: 500000, subcontractors: 300000, equipment: 100000 };
const project = async (o, extra = {}) => (await o.post('/projects', { name: 'Tower', budget, floors: 2, ...extra }, 201)).body.project.id;
const left = async (o, id) => (await o.get('/projects/' + id)).body.project.budget;

before(async () => {
  await mongoose.connect(process.env.TEST_MONGO_URL || 'mongodb://127.0.0.1:27017/monolith_test');
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

test('the match pays only for what arrived, at the approved price', () => {
  const m = (qty, rate, countedQty, bq, br) => matchOrder({ qty, rate, countedQty, bill: { qty: bq, rate: br, amount: Math.round(bq * br) } });
  assert.deepEqual([m(10000, 18, 9200, 10000, 18).payAmount, m(10000, 18, 9200, 10000, 18).saved, m(10000, 18, 9200, 10000, 18).missing], [165600, 14400, 800]);
  assert.equal(m(100, 10, 100, 100, 10).ok, true);
  assert.equal(m(100, 10, 100, 100, 12).payAmount, 1000); // price raised quietly
  assert.equal(m(100, 10, 130, 130, 10).payAmount, 1000); // more than was ordered
  assert.equal(m(100, 10, 130, 130, 10).ok, false);
  assert.equal(m(100, 10, 100, 100, 9).payAmount, 900); // cheaper bill is fine
  assert.equal(m(100, 10, 0, 100, 10).payAmount, 0);
  assert.equal(m(8, 250000, 7.4, 8, 250000).missing, 0.6); // no 0.5999999
});

test('full order: engineer asks, manager checks, owner approves, short delivery is held, pays for arrived only', async () => {
  const o = await company('Flow');
  const p = await project(o);
  const m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]);
  const id = (await e.post('/orders', { project: p, item: 'Bricks', unit: 'pieces', qty: 10000 }, 201)).body.order.id;
  await o.post(`/orders/${id}/approve`, {}, 409); // no price yet
  await e.post(`/orders/${id}/check`, { rate: 18, supplierName: 'Ravi' }, 403);
  await m.post(`/orders/${id}/check`, { rate: 18, supplierName: 'Ravi Bricks' }, 200);
  assert.equal((await left(o, p)).lines.materials.waiting, 180000);
  await m.post(`/orders/${id}/approve`, {}, 403);
  await o.post(`/orders/${id}/pay`, {}, 409);
  await o.post(`/orders/${id}/approve`, {}, 200);
  let b = (await left(o, p)).lines.materials;
  assert.deepEqual([b.waiting, b.promised, b.left], [0, 180000, 820000]);

  const noPhoto = await e.post(`/orders/${id}/count`, { qty: 9200 }, 400);
  assert.equal(noPhoto.body.error.code, 'PHOTO_NEEDED');
  await e.post(`/orders/${id}/count`, { qty: 9200, photos: [await e.photo()] }, 200);
  const held = (await m.post(`/orders/${id}/bill`, { qty: 10000, rate: 18 }, 200)).body.order;
  assert.equal(held.status, 'held'); assert.equal(held.match.missing, 800);
  const seen = (await e.get('/orders/' + id)).body.order; // engineers never see money
  for (const k of ['rate', 'amount', 'bill', 'match', 'saved']) assert.equal(seen[k], undefined);
  assert.equal(seen.status, 'counted');
  assert.ok(!JSON.stringify((await e.get('/today')).body).includes('"rate"'));
  await m.post(`/orders/${id}/pay`, {}, 403);
  assert.equal((await o.post(`/orders/${id}/pay`, {}, 409)).body.error.code, 'CHOOSE'); // 800 would be left
  const paid = (await o.post(`/orders/${id}/pay`, { rest: 'close' }, 200)).body.order;
  assert.deepEqual([paid.status, paid.paidAmount, paid.saved], ['paid', 165600, 14400]);
  b = (await left(o, p)).lines.materials;
  assert.deepEqual([b.spent, b.promised, b.left], [165600, 0, 834400]);
  const s = (await o.get('/suppliers')).body.suppliers[0];
  assert.deepEqual([s.bills, s.short, s.saved], [1, 1, 14400]);
  assert.equal((await o.get('/today')).body.saved, 14400);
});

test('missing goods that arrive later release the payment', async () => {
  const o = await company('Later'); const p = await project(o);
  const id = (await o.post('/orders', { project: p, item: 'Tiles', unit: 'boxes', qty: 300, rate: 100, supplierName: 'Shah' }, 201)).body.order.id;
  await o.post(`/orders/${id}/approve`, {}, 200);
  await o.post(`/orders/${id}/bill`, { qty: 300, rate: 100 }, 200);
  assert.equal((await o.post(`/orders/${id}/pay`, {}, 409)).body.error.code, 'NOTHING_ARRIVED');
  await o.post(`/orders/${id}/count`, { qty: 288, photos: [await o.photo()] }, 200);
  await o.post(`/orders/${id}/chase`, {}, 200);
  assert.equal((await o.post(`/orders/${id}/count`, { qty: 12 }, 200)).body.order.status, 'ready');
  assert.equal((await o.post(`/orders/${id}/pay`, {}, 200)).body.order.paidAmount, 30000);
});

test('pressing pay ten times at once pays once', async () => {
  const o = await company('Race'); const p = await project(o);
  const id = (await o.post('/orders', { project: p, item: 'Sand', unit: 'truckloads', qty: 5, rate: 100, supplierName: 'S' }, 201)).body.order.id;
  await o.post(`/orders/${id}/approve`, {}, 200); await o.post(`/orders/${id}/count`, { qty: 5 }, 200); await o.post(`/orders/${id}/bill`, { qty: 5, rate: 100 }, 200);
  const all = await Promise.all(Array.from({ length: 10 }, () => o.post(`/orders/${id}/pay`, {})));
  assert.equal(all.filter((r) => r.status === 200).length, 1);
  assert.equal(all.filter((r) => r.status === 409).length, 9);
  assert.equal((await Order.findById(id)).steps.filter((s) => s.status === 'paid').length, 1);
});

test('orders made at the same time get different numbers', async () => {
  const o = await company('Numbers'); const p = await project(o);
  const all = await Promise.all(Array.from({ length: 12 }, () => o.post('/orders', { project: p, item: 'Nails', unit: 'kg', qty: 1 }, 201)));
  assert.equal(new Set(all.map((r) => r.body.order.number)).size, 12);
  assert.equal((await verify(o.companyId)).ok, true);
});

test('warnings: over budget, price rise, asked twice', async () => {
  const o = await company('Warn'); const p = await project(o);
  const mk = async (d) => (await o.post('/orders', { project: p, item: 'Cement', unit: 'bags', supplierName: 'C', ...d }, 201)).body.order;
  const a = await mk({ qty: 10, rate: 1400 }); await o.post(`/orders/${a.id}/approve`, {}, 200);
  const b = await mk({ item: 'cement', qty: 10, rate: 1450 });
  assert.deepEqual(b.warnings.map((w) => w.key).sort(), ['price', 'twin']);
  const big = await mk({ item: 'Gold', qty: 1, rate: 1500000 });
  assert.equal(big.warnings[0].key, 'line');
  assert.equal((await o.post(`/orders/${big.id}/approve`, {}, 409)).body.error.code, 'OVER_BUDGET');
  await o.post(`/orders/${big.id}/approve`, { evenIfOver: true }, 200);
});

test('small clean orders skip the owner when the owner allows it', async () => {
  const o = await company('Limit'); const p = await project(o); const m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]);
  await m.patch('/company', { managerLimit: 5000 }, 403);
  await o.patch('/company', { managerLimit: 5000 }, 200);
  const go = async (rate) => { const id = (await e.post('/orders', { project: p, item: 'Item' + rate, unit: 'kg', qty: 1 }, 201)).body.order.id; return (await m.post(`/orders/${id}/check`, { rate, supplierName: 'Q' }, 200)).body.order.status; };
  assert.equal(await go(5000), 'approved'); assert.equal(await go(5001), 'checked');
});

test('one company can never reach another company', async () => {
  const a = await company('A'), b = await company('B');
  const p = await project(a), pb = await project(b);
  const id = (await a.post('/orders', { project: p, item: 'X', unit: 'kg', qty: 1, rate: 1, supplierName: 'S' }, 201)).body.order.id;
  const photo = await a.photo(); const sup = (await a.get('/suppliers')).body.suppliers[0].id;
  const member = await join(a, 'engineer', [p]);
  for (const url of [`/projects/${p}`, `/orders/${id}`, `/files/${photo}`, `/projects/${p}/report.csv`]) await b.get(url, 404);
  for (const s of ['approve', 'pay', 'count', 'bill', 'check', 'reject', 'chase']) await b.post(`/orders/${id}/${s}`, { qty: 1, rate: 1, supplierName: 'S' }, 404);
  await b.patch('/projects/' + p, { name: 'Mine' }, 404);
  await b.patch('/team/' + member.id, { active: false }, 404);
  await b.post('/orders', { project: p, item: 'X', unit: 'kg', qty: 1 }, 400);
  await b.post('/orders', { project: pb, item: 'X', unit: 'kg', qty: 1, rate: 1, supplier: sup }, 400);
  await b.post('/invites', { name: 'Zed', email: 'z@x.test', role: 'client', projects: [p] }, 400);
  await b.patch('/projects/' + pb, { members: [member.id] }, 400);
  await b.post(`/projects/${pb}/logs`, { note: 'x', photos: [photo] }, 400);
  assert.equal((await b.get('/orders')).body.orders.length, 0);
  assert.ok(!JSON.stringify((await b.get('/history')).body).includes('Tower' + 'A'));
});

test('people see only their own projects and role', async () => {
  const o = await company('Roles'); const p1 = await project(o), p2 = await project(o, { name: 'Secret' });
  const e = await join(o, 'engineer', [p1]), c = await join(o, 'client', [p1]), s = await join(o, 'subcontractor', [p1]);
  await e.get('/projects/' + p1); await e.get('/projects/' + p2, 404);
  for (const who of [e, c, s]) {
    assert.ok(!JSON.stringify((await who.get('/projects/' + p1)).body).includes('budget'));
    await who.get('/history', 403); await who.get('/billing', 403); await who.get('/team', 403); await who.get('/admin', 403); await who.get('/suppliers', 403);
    await who.post('/projects', { name: 'x', budget }, 403);
  }
  await o.get('/admin', 403);
  await c.get('/orders', 403); await s.get('/orders', 403); await c.get('/claims', 403);
  // clients see a photo only after it is shared with them
  const hidden = await o.photo(); await o.post(`/projects/${p1}/logs`, { note: 'inside', photos: [hidden] }, 201);
  await c.get('/files/' + hidden, 404); await e.get('/files/' + hidden);
  const open = await o.photo(); await o.post(`/projects/${p1}/updates`, { text: 'Slab done', photos: [open] }, 201);
  await c.get('/files/' + open);
  assert.equal((await c.get('/today')).body.updates[0].text, 'Slab done');
});

test('subcontractor claim goes through manager and owner, and counts in the budget', async () => {
  const o = await company('Claims'); const p = await project(o); const m = await join(o, 'manager', [p]), s = await join(o, 'subcontractor', [p]), s2 = await join(o, 'subcontractor', [p]);
  assert.equal((await s.post('/claims', { project: p, title: 'Wiring', amount: 250000 }, 409)).body.error.code, 'NO_CONTRACT');
  await m.agent.put(`/api/projects/${p}/contracts`).send({ user: s.id, title: 'Wiring', amount: 280000 }).expect(403);
  assert.equal((await o.agent.put(`/api/projects/${p}/contracts`).send({ user: s.id, title: 'Wiring', amount: 310000 })).body.error.code, 'OVER_BUDGET');
  await o.agent.put(`/api/projects/${p}/contracts`).send({ user: s.id, title: 'Wiring', amount: 280000 }).expect(200);
  assert.equal((await left(o, p)).lines.subcontractors.left, 20000); // promised before the first claim
  await s.post('/claims', { project: p, title: 'Wiring', amount: 250000 }, 201);
  assert.equal((await s2.get('/claims')).body.claims.length, 0);
  const id = (await o.get('/claims')).body.claims[0].id;
  await o.post(`/claims/${id}/approve`, {}, 409); await m.post(`/claims/${id}/check`, {}, 200); await m.post(`/claims/${id}/approve`, {}, 403);
  await s.post(`/claims/${id}/approve`, {}, 403);
  await o.post(`/claims/${id}/approve`, {}, 200);
  assert.equal((await left(o, p)).lines.subcontractors.left, 20000); // approving a claim does not count the money twice
  await o.post(`/claims/${id}/pay`, {}, 200); await o.post(`/claims/${id}/pay`, {}, 409);
  const both = await Promise.all([1, 2, 3].map(() => s.post('/claims', { project: p, title: 'Rest', amount: 30000 })));
  assert.equal(both.filter((r) => r.status === 201).length, 1); // only one fits in the last 30,000
  assert.equal((await s.post('/claims', { project: p, title: 'Extra', amount: 1 }, 409)).body.error.code, 'OVER_CONTRACT');
  const rest = (await o.get('/claims')).body.claims[0].id; await m.post(`/claims/${rest}/reject`, { reason: 'Not finished' }, 200);
  await s.post('/claims', { project: p, title: 'Rest again', amount: 30000 }, 201); // a rejected claim gives the room back
  await o.agent.put(`/api/projects/${p}/contracts`).send({ user: s.id, title: 'Wiring', amount: 100 }).expect(409);
});

test('plan limits hold, and free roles stay free', async () => {
  const o = await company('Small', 'site'); const p = await project(o);
  assert.equal((await o.post('/projects', { name: 'Two', budget }, 402)).body.error.code, 'PLAN_LIMIT');
  for (let i = 0; i < 4; i++) await o.post('/invites', { name: 'Ed', email: `s${i}@small.test`, role: 'engineer', projects: [p] }, 201);
  await o.post('/invites', { name: 'Ed', email: 's9@small.test', role: 'engineer' }, 402);
  await o.post('/invites', { name: 'Cee', email: 'c@small.test', role: 'client', projects: [p] }, 201);
  await o.patch('/projects/' + p, { status: 'finished' }, 200); await project(o);
  await o.patch('/projects/' + p, { status: 'active' }, 402);
  await o.post('/billing/plan', { plan: 'firm' }, 200); await o.patch('/projects/' + p, { status: 'active' }, 200);
  await o.post('/billing/plan', { plan: 'site' }, 402);
});

test('billing: trial ends, declined card, retry, monthly renewal, cancel', async () => {
  const o = await company('Bill'); const day = 86400000;
  await Company.updateOne({ _id: o.companyId }, { trialEndsAt: new Date(Date.now() - day) });
  await runRenewals();
  assert.equal((await o.post('/projects', { name: 'x', budget }, 402)).body.error.code, 'PLAN_ENDED');
  await o.get('/projects'); // reading still works
  assert.equal((await o.post('/billing/plan', { plan: 'firm', token: 'test_declined' }, 402)).body.error.code, 'DECLINED');
  const twice = await Promise.all([1, 2, 3].map(() => o.post('/billing/plan', { plan: 'firm' })));
  assert.equal(twice.filter((r) => r.status === 200).length, 1);
  await project(o);
  const paid = () => Invoice.countDocuments({ company: o.companyId, status: 'paid' });
  assert.equal(await paid(), 1);
  await Company.updateOne({ _id: o.companyId }, { periodEnd: new Date(Date.now() - 1000) });
  await Promise.all([runRenewals(), runRenewals(), runRenewals()]);
  assert.equal(await paid(), 2);
  await Company.updateOne({ _id: o.companyId }, { periodEnd: new Date(Date.now() - 1000), paymentToken: 'test_declined' });
  await runRenewals();
  assert.equal((await o.get('/billing')).body.status, 'past_due');
  await o.post('/projects', { name: 'grace', budget }, 201);
  await Company.updateOne({ _id: o.companyId }, { pastDueSince: new Date(Date.now() - 8 * day) });
  await runRenewals(); await o.post('/projects', { name: 'no', budget }, 402);
  await o.post('/billing/plan', { plan: 'group' }, 200);
  await o.post('/billing/cancel', { cancel: true }, 200);
  await Company.updateOne({ _id: o.companyId }, { periodEnd: new Date(Date.now() - 1000) }); await runRenewals();
  assert.equal((await o.get('/billing')).body.status, 'cancelled');
});

test('audit history: cannot be changed through the app, and changes in the database are found', async () => {
  const o = await company('Audit'); await project(o); await project(o);
  assert.equal((await o.get('/history/verify')).body.ok, true);
  await assert.rejects(Audit.updateOne({ company: o.companyId, seq: 2 }, { text: 'nothing happened' }), /cannot be changed/);
  await assert.rejects(Audit.deleteMany({ company: o.companyId }), /cannot be changed/);
  const raw = mongoose.connection.db.collection('audits'), q = { company: new mongoose.Types.ObjectId(o.companyId), seq: 2 };
  const old = await raw.findOne(q);
  await raw.updateOne(q, { $set: { text: 'nothing happened' } });
  assert.deepEqual((await o.get('/history/verify')).body, { ok: false, brokenAt: 2, checked: 1 });
  await raw.updateOne(q, { $set: { text: old.text } }); assert.equal((await verify(o.companyId)).ok, true);
  await raw.deleteOne({ ...q, seq: 3 }); assert.equal((await verify(o.companyId)).ok, false); // cutting off the end is found too
  const x = await company('Busy'); const u = await User.findOne({ email: x.email });
  await Promise.all(Array.from({ length: 15 }, (_, i) => record(u, 'test', 'at once ' + i)));
  assert.deepEqual(await verify(x.companyId), { ok: true, checked: 16 });
});

test('login safety', async () => {
  const o = await company('Safe');
  const wrong = await request(app).post('/api/auth/login').send({ email: o.email, password: 'nope' }), none = await request(app).post('/api/auth/login').send({ email: 'no@no.test', password: 'nope' });
  assert.deepEqual([wrong.status, wrong.body], [none.status, none.body]);
  assert.equal((await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } })).status, 400);
  assert.equal((await request(app).get('/api/today')).status, 401);
  assert.equal((await o.agent.post('/api/projects').set('Origin', 'https://evil.test').send({ name: 'x', budget })).status, 403);
  const login = await request(app).post('/api/auth/login').send({ email: o.email.toUpperCase(), password: 'password1' });
  assert.match(login.headers['set-cookie'][0], /HttpOnly/); assert.equal(login.body.token, undefined); assert.ok(!JSON.stringify(login.body).includes('passwordHash'));
  const t = await request(app).post('/api/auth/login').set('x-client', 'api').send({ email: o.email, password: 'password1' });
  assert.equal((await request(app).get('/api/me').set('Authorization', 'Bearer ' + t.body.token)).status, 200);
  await o.post('/me/password', { current: 'password1', password: 'password2' }, 200);
  assert.equal((await request(app).get('/api/me').set('Authorization', 'Bearer ' + t.body.token)).status, 401); // old sessions end
  await o.get('/me');
  assert.equal((await request(app).post('/api/auth/demo').send({ role: 'owner' })).status, 404);
});

test('invites work once, and removed people are out at once', async () => {
  const o = await company('Team'); const p = await project(o); const e = await join(o, 'engineer', [p]);
  assert.equal((await request(app).post('/api/invites/' + e.token).send({ name: 'again', password: 'password1' })).status, 404);
  await e.get('/today'); await o.patch('/team/' + e.id, { active: false }, 200); await e.get('/today', 401);
  assert.equal((await request(app).post('/api/auth/login').send({ email: e.email, password: 'password1' })).status, 401);
  const m = await join(o, 'manager', [p]); await m.post('/invites', { name: 'xo', email: 'mm@x.test', role: 'manager' }, 403);
});

test('files: disguised files refused, reports safe in spreadsheets', async () => {
  const o = await company('Files'); const p = await project(o);
  assert.equal((await o.agent.post('/api/files').attach('file', Buffer.from('<script>alert(1)</script>....'), 'a.jpg')).status, 400);
  assert.equal((await o.agent.post('/api/files').attach('file', Buffer.alloc(9 * 1024 * 1024), 'a.jpg')).status, 413);
  await o.post('/orders', { project: p, item: '=HYPERLINK("http://x")', unit: 'kg', qty: 1 }, 201);
  assert.ok((await o.get(`/projects/${p}/report.csv`)).text.includes(`"'=HYPERLINK`));
  await o.get('/orders/' + nobody, 404); await o.get('/orders/not-an-id', 404);
});

test('platform admin sees payments, not projects', async () => {
  const bcrypt = (await import('bcryptjs')).default;
  await User.create({ name: 'Admin', email: 'root@x.test', role: 'platform_admin', passwordHash: await bcrypt.hash('password1', 4) });
  const agent = request.agent(app); await agent.post('/api/auth/login').send({ email: 'root@x.test', password: 'password1' });
  const a = as(agent); const c = await company('Late'); await c.post('/billing/plan', { plan: 'site' }, 200);
  await Company.updateOne({ _id: c.companyId }, { status: 'past_due', pastDueSince: new Date() });
  const before = (await a.get('/admin')).body.monthly;
  await a.post(`/admin/companies/${c.companyId}/retry`, { token: 'test_declined' }, 402);
  await a.post(`/admin/companies/${c.companyId}/retry`, {}, 200);
  assert.equal((await a.get('/admin')).body.monthly, before + 9000);
  await a.get('/projects', 403); await a.get('/today', 403);
  await a.patch(`/admin/companies/${c.companyId}`, { status: 'suspended' }, 200); await c.post('/projects', { name: 'x', budget }, 402);
});

test('one busy person does not block the rest of the office', async () => {
  const a = await company('Busy A'), b = await company('Busy B');
  process.env.TEST_LIMITS = '1';
  try {
    let last; for (let i = 0; i < 13; i++) last = (await Promise.all(Array.from({ length: 50 }, () => a.agent.get('/api/me')))).at(-1);
    assert.equal(last.status, 429);
    await b.get('/me'); // same internet address, different person
  } finally { delete process.env.TEST_LIMITS; }
});

test('the buyer does not count: with an engineer on site, only the engineer can', async () => {
  const o = await company('Duties'); const p = await project(o); const m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]);
  const id = (await o.post('/orders', { project: p, item: 'Sand', unit: 'truckloads', qty: 10, rate: 100, supplierName: 'S' }, 201)).body.order.id;
  const ok = (await o.post(`/orders/${id}/approve`, {}, 200)).body.order;
  assert.equal(ok.can.count, false);
  await o.post(`/orders/${id}/count`, { qty: 10 }, 409); await m.post(`/orders/${id}/count`, { qty: 10 }, 409);
  await e.post(`/orders/${id}/count`, { qty: 10 }, 200);
  await o.post(`/orders/${id}/fix-count`, { total: 9, reason: 'x' }, 409);
  await e.post(`/orders/${id}/bill`, { qty: 10, rate: 100 }, 403);
});

test('mistakes can be put right until payment, and leave a trail', async () => {
  const o = await company('Mistakes'); const p = await project(o); const m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]), e2 = await join(o, 'engineer', [p]);
  const mk = async () => (await e.post('/orders', { project: p, item: 'Cement', unit: 'bags', qty: 1000 }, 201)).body.order.id;
  const id = await mk(), url = `/orders/${id}`, fix = { item: 'Cement', unit: 'bags', qty: 100 };
  await e2.patch(url, fix, 409); // somebody else's order
  await m.post(url + '/check', { rate: 1000, supplierName: 'Pak' }, 200);
  const back = (await e.patch(url, fix, 200)).body.order; // changed after the price: the office looks again
  assert.equal(back.status, 'requested'); assert.equal((await left(o, p)).lines.materials.waiting, 0);
  await m.post(url + '/check', { rate: 1000, supplierName: 'Pak' }, 200); await m.post(url + '/check', { rate: 900, supplierName: 'Pak' }, 200);
  assert.equal((await left(o, p)).lines.materials.waiting, 90000);
  await o.post(url + '/approve', {}, 200); await e.patch(url, fix, 409); await e.post(url + '/cancel', { reason: 'x' }, 409);
  const photo = await e.photo(); await e.post(url + '/count', { qty: 80, photos: [photo] }, 200);
  await o.post(url + '/cancel', { reason: 'late' }, 409); // something arrived
  await m.post(url + '/bill', { qty: 100, rate: 900 }, 200);
  let s = (await o.get('/suppliers')).body.suppliers[0]; assert.equal(s.short, 1);
  const fixed = (await e.post(url + '/fix-count', { total: 100, reason: 'Missed one stack' }, 200)).body.order;
  assert.equal((await o.get(url)).body.order.status, 'ready'); assert.equal(fixed.countedQty, 100); assert.equal(fixed.counts.length, 2);
  s = (await o.get('/suppliers')).body.suppliers[0]; assert.equal(s.short, 0); // our mistake is not held against them
  await m.post(url + '/bill', { qty: 110, rate: 900 }, 400); // must say why
  assert.equal((await m.post(url + '/bill', { qty: 110, rate: 900, because: 'supplier' }, 200)).body.order.status, 'held');
  assert.equal((await m.post(url + '/bill', { qty: 100, rate: 900, because: 'supplier' }, 200)).body.order.status, 'ready');
  s = (await o.get('/suppliers')).body.suppliers[0]; assert.equal(s.short, 1); // the supplier did send a wrong bill once
  await o.post(url + '/pay', {}, 200);
  await e.post(url + '/fix-count', { total: 90, reason: 'x' }, 409); await m.post(url + '/bill', { qty: 90, rate: 900, because: 'typing' }, 409);
  const h = JSON.stringify((await o.get('/history')).body); for (const w of ['1,000 bags to Cement, 100 bags', 'from 80 to 100: Missed one stack', 'from 110 at Rs 900 to 100']) assert.ok(h.includes(w), w);
  const two = await mk(); await e.post(`/orders/${two}/cancel`, { reason: 'Asked twice' }, 200);
  const three = await mk(); await m.post(`/orders/${three}/check`, { rate: 900, supplierName: 'Pak' }, 200); await o.post(`/orders/${three}/approve`, {}, 200);
  assert.equal((await left(o, p)).lines.materials.promised, 900000);
  await o.post(`/orders/${three}/cancel`, { reason: 'Not needed' }, 200); assert.equal((await left(o, p)).lines.materials.promised, 0);
});

test('a manager cannot spend without the owner, and a site needs a budget', async () => {
  const o = await company('Wages'); const p = await project(o); const m = await join(o, 'manager', [p]);
  await m.post(`/projects/${p}/expenses`, { category: 'labour', title: 'Wages', amount: 40000 }, 201);
  let b = (await left(o, p)).lines.labour; assert.deepEqual([b.spent, b.waiting], [0, 40000]);
  const id = (await o.get('/today')).body.costs[0].id; await m.post(`/expenses/${id}/approve`, {}, 403);
  await o.post(`/expenses/${id}/approve`, {}, 200); await o.post(`/expenses/${id}/approve`, {}, 409);
  b = (await left(o, p)).lines.labour; assert.deepEqual([b.spent, b.waiting], [40000, 0]);
  await o.post(`/projects/${p}/expenses`, { category: 'labour', title: 'Wages', amount: 1000 }, 201); assert.equal((await left(o, p)).lines.labour.spent, 41000);
  await o.post('/projects', { name: 'Empty', budget: { materials: 0, labour: 0, subcontractors: 0, equipment: 0 } }, 400);
});

test('floors can be added, and removed only before work starts', async () => {
  const o = await company('Floors'); const p = await project(o); const st = async () => (await o.get('/projects/' + p)).body.project.stages;
  await o.post(`/projects/${p}/stages`, { name: 'Roof' }, 201); await o.post(`/projects/${p}/stages`, { name: 'roof' }, 400);
  let s = await st(); assert.deepEqual(s.slice(-2).map((x) => x.name), ['Roof', 'Finishing']);
  await o.patch(`/projects/${p}/stages/${s[0]._id}`, { status: 'doing' }, 200); await o.del(`/projects/${p}/stages/${s[0]._id}`, {}, 409);
  await o.del(`/projects/${p}/stages/${s.at(-2)._id}`, {}, 200); assert.equal((await st()).length, s.length - 1);
});

// ---- one order in several parts
async function ordered(name, qty = 560, rate = 100) {
  const o = await company(name), p = await project(o), m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]);
  const id = (await m.post('/orders', { project: p, item: 'Cement', unit: 'bags', qty, rate, supplierName: 'Pak Cement House' }, 201)).body.order.id;
  await o.post(`/orders/${id}/approve`, {}, 200);
  const count = async (n) => (await e.post(`/orders/${id}/count`, { qty: n, photos: [await e.photo()] }, 200)).body.order;
  const bill = async (d, status = 200) => (await m.post(`/orders/${id}/bill`, d, status)).body;
  const see = async () => (await o.get('/orders/' + id)).body.order;
  return { o, m, e, p, id, count, bill, see, act: (s, d = {}, status = 200) => o.post(`/orders/${id}/${s}`, d, status) };
}
test('560 ordered, 620 came, 500 billed: every difference is decided before the order is done', async () => {
  const t = await ordered('Case');
  await t.count(620); await t.bill({ qty: 500, rate: 100 });
  let x = await t.see();
  assert.deepEqual([x.status, x.match.problem, x.extra], ['held', 'extra', 60]);
  assert.equal((await t.act('pay', {}, 409)).body.error.code, 'DECIDE_EXTRA');
  await t.m.post(`/orders/${t.id}/extra`, { keep: true }, 403);
  await t.act('extra', { keep: false });
  x = await t.see(); assert.deepEqual([x.countedQty, x.match.problem, x.match.billShort], [560, 'short', 60]);
  assert.equal((await t.act('pay', { rest: 'close' }, 409)).body.error.code, 'NOT_BILLED'); // 60 bags are here and not billed
  await t.act('pay', { rest: 'wait' });
  x = await t.see(); assert.deepEqual([x.status, x.paidQty, x.paidAmount, x.bill], ['counted', 500, 50000, null]);
  let b = (await left(t.o, t.p)).lines.materials; assert.deepEqual([b.spent, b.promised], [50000, 6000]);
  await t.bill({ qty: 60, rate: 100 });
  assert.equal((await t.see()).status, 'ready');
  await t.act('pay');
  x = await t.see(); assert.deepEqual([x.status, x.paidQty, x.paidAmount, x.payments.length], ['paid', 560, 56000, 2]);
  b = (await left(t.o, t.p)).lines.materials; assert.deepEqual([b.spent, b.promised], [56000, 0]);
  assert.match((await t.o.agent.get(`/api/projects/${t.p}/report.csv`)).text, /,560,560,560,56000,56000,0/);
});
test('keeping the extra makes it part of the order and of the budget', async () => {
  const t = await ordered('Keep');
  await t.count(620); await t.act('extra', { keep: true });
  let x = await t.see(); assert.deepEqual([x.approvedQty, x.amount, x.extra, x.status], [620, 62000, 0, 'counted']);
  await t.bill({ qty: 620, rate: 100 }); assert.equal((await t.see()).status, 'ready');
  await t.e.post(`/orders/${t.id}/fix-count`, { total: 600, reason: 'Counted twice' }, 200); // the count was wrong: only 40 extra came
  x = await t.see(); assert.deepEqual([x.approvedQty, x.amount, x.match.missing], [600, 60000, 20]);
  const big = await ordered('Keep big', 6000, 150); await big.count(7000);
  assert.equal((await big.act('extra', { keep: true }, 409)).body.error.code, 'OVER_BUDGET');
  await big.act('extra', { keep: true, evenIfOver: true });
});
test('a matching bill for a part does not finish the order: wait, count more, or close', async () => {
  const t = await ordered('Part');
  await t.count(500); await t.bill({ qty: 500, rate: 100 });
  let x = await t.see(); assert.deepEqual([x.status, x.match.problem, x.match.toCome], ['held', 'more', 60]);
  await t.act('pay', { rest: 'wait' }); x = await t.see(); assert.equal(x.status, 'approved');
  await t.e.post(`/orders/${t.id}/fix-count`, { total: 400, reason: 'No' }, 400); // 500 are already paid
  assert.equal((await t.count(20)).countedQty, 520);
  await t.bill({ qty: 20, rate: 100 }); await t.act('pay', { rest: 'wait' });
  await t.m.post(`/orders/${t.id}/close`, { reason: 'Enough' }, 403);
  await t.act('close', { reason: 'Supplier has no more' });
  x = await t.see(); assert.deepEqual([x.status, x.paidQty, x.paidAmount], ['paid', 520, 52000]);
  assert.equal((await left(t.o, t.p)).lines.materials.promised, 0);
  await t.act('pay', { rest: 'wait' }, 409);
  assert.equal((await t.o.get('/suppliers')).body.suppliers[0].short, 0); // late goods are not a false bill
});
test('a bill before the count waits, and nobody is blamed', async () => {
  const t = await ordered('Early');
  await t.bill({ qty: 560, rate: 100 });
  const x = await t.see(); assert.deepEqual([x.status, x.can.ask, x.can.fixBill, x.can.counters], ['approved', false, true, ['New engineer']]);
  await t.act('chase', {}, 409); assert.equal((await t.act('pay', {}, 409)).body.error.code, 'NOTHING_ARRIVED');
  await t.count(560); assert.equal((await t.see()).status, 'ready');
});
test('prices: only the owner accepts a higher one, a very low one is questioned', async () => {
  const t = await ordered('Price');
  await t.count(560); await t.bill({ qty: 560, rate: 120 });
  assert.equal((await t.see()).match.problem, 'price');
  await t.m.post(`/orders/${t.id}/price`, { rate: 120, reason: 'Market' }, 403); await t.act('price', { rate: 120 }, 400);
  await t.act('price', { rate: 120, reason: 'Market went up' });
  const x = await t.see(); assert.deepEqual([x.status, x.amount], ['ready', 67200]); assert.match(x.steps.at(-1).text, /Rs 100 to Rs 120: Market/);
  assert.ok(!JSON.stringify((await t.e.get('/orders/' + t.id)).body).includes('Market')); // engineers do not see prices, not even in the story
  assert.equal((await t.o.get('/suppliers')).body.suppliers[0].short, 0);
  const l = await ordered('Low', 10, 150); await l.count(10); await l.bill({ qty: 10, rate: 100 });
  assert.deepEqual([(await l.see()).status, (await l.see()).match.problem], ['held', 'cheap']); await l.act('pay');
});
test('a bill number used twice asks again, and the engineer sees finished orders without money', async () => {
  const t = await ordered('Twice', 10); await t.count(10); await t.bill({ qty: 10, rate: 100, reference: 'A-77' }); await t.act('pay');
  const id = (await t.o.post('/orders', { project: t.p, item: 'Sand', unit: 'kg', qty: 5, rate: 10, supplierName: 'pak cement house' }, 201)).body.order.id;
  await t.o.post(`/orders/${id}/approve`, {}, 200);
  assert.equal((await t.m.post(`/orders/${id}/bill`, { qty: 5, rate: 10, reference: ' a-77 ' }, 409)).body.error.code, 'SAME_BILL');
  await t.m.post(`/orders/${id}/bill`, { qty: 5, rate: 10, reference: 'a-77', sure: true }, 200);
  const done = (await t.e.get('/orders?show=done')).body.orders; assert.equal(done.length, 1);
  for (const k of ['rate', 'amount', 'bill', 'paidAmount', 'payments']) assert.equal(done[0][k], undefined);
});
test('pressing "pay and wait" many times at once pays once', async () => {
  const t = await ordered('Race two'); await t.count(500); await t.bill({ qty: 500, rate: 100 });
  const all = await Promise.all(Array.from({ length: 8 }, () => t.o.post(`/orders/${t.id}/pay`, { rest: 'wait' })));
  assert.equal(all.filter((r) => r.status === 200).length, 1); assert.equal((await t.see()).paidAmount, 50000);
});

test('manager first for claims, floors are finished by the office, tasks can be changed', async () => {
  const o = await company('Order of things'), p = await project(o), m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]), s = await join(o, 'subcontractor', [p]);
  await o.agent.put(`/api/projects/${p}/contracts`).send({ user: s.id, title: 'Wiring', amount: 100000 }).expect(200);
  await s.post('/claims', { project: p, title: 'Wiring one', amount: 1000 }, 201);
  let c = (await o.get('/today')).body.claims[0]; assert.equal(c.waitingFor, 'New manager');
  assert.equal((await o.post(`/claims/${c.id}/check`, {}, 409)).body.error.code, 'MANAGER_FIRST');
  await m.post(`/claims/${c.id}/reject`, { reason: 'Half done' }, 200);
  assert.ok((await o.get('/me/notes')).body.notes.some((x) => x.text === 'Tower: rejected Wiring one, Rs 1,000. Half done'));
  await s.post('/claims', { project: p, title: 'Wiring two', amount: 1000 }, 201); c = (await o.get('/today')).body.claims[0];
  await m.post(`/claims/${c.id}/check`, {}, 200); await o.post(`/claims/${c.id}/approve`, {}, 200);
  assert.equal((await o.get('/today')).body.claims[0].status, 'approved'); // stays until it is paid

  const stage = (await o.get('/projects/' + p)).body.project.stages[0]._id;
  await e.patch(`/projects/${p}/stages/${stage}`, { status: 'doing' }, 200); await e.patch(`/projects/${p}/stages/${stage}`, { status: 'done' }, 403);
  await m.patch(`/projects/${p}/stages/${stage}`, { status: 'done' }, 200); await e.patch(`/projects/${p}/stages/${stage}`, { status: 'doing' }, 403);
  await m.post(`/projects/${p}/tasks`, { stage, title: 'Call the bank', assignee: m.id }, 201);
  const t = (await m.get('/today')).body.tasks[0]; assert.equal(t.title, 'Call the bank');
  await e.patch('/tasks/' + t.id, { done: true }, 403); await e.patch('/tasks/' + t.id, { title: 'Mine' }, 403);
  await m.patch('/tasks/' + t.id, { title: 'Pour the slab', assignee: e.id, due: null }, 200);
  assert.ok((await e.get('/me/notes')).body.notes.some((x) => x.text === 'Tower, Foundation: new task, Pour the slab' && x.link === `/app/projects/${p}?floor=${stage}`));
  await e.patch('/tasks/' + t.id, { done: true }, 200); await e.del('/tasks/' + t.id, {}, 403); await m.del('/tasks/' + t.id, {}, 200);
  await e.post(`/projects/${p}/logs`, { kind: 'problem', note: 'Pump broken' }, 201); assert.equal((await o.get('/today')).body.problems[0].project.name, 'Tower');
});

test('documents: each person sees and opens only what is meant for them', async () => {
  const o = await company('Papers'), p = await project(o), m = await join(o, 'manager', [p]), e = await join(o, 'engineer', [p]), c = await join(o, 'client', [p]);
  const add = async (name, see) => { const file = await m.photo(); await m.post(`/projects/${p}/documents`, { name, file, ...(see ? { see } : {}) }, 201); return file; };
  const secret = await add('Loan'), plan = await add('Plan', 'team'), open = await add('Drawing', 'everyone');
  const names = async (w) => (await w.get('/projects/' + p)).body.project.documents.map((d) => d.name).sort();
  assert.deepEqual([await names(o), await names(e), await names(c)], [['Drawing', 'Loan', 'Plan'], ['Drawing', 'Plan'], ['Drawing']]);
  await e.get('/files/' + secret, 404); await e.get('/files/' + plan); await c.get('/files/' + plan, 404); await c.get('/files/' + open);
  const news = async (w) => (await w.get('/me/notes')).body.notes.filter((x) => x.text.includes('new document')).length;
  assert.deepEqual([await news(o), await news(e), await news(c), await news(m)], [3, 2, 1, 0]);
  const d = (await o.get('/projects/' + p)).body.project.documents.find((x) => x.name === 'Drawing').id;
  await m.patch(`/projects/${p}/documents/${d}`, { see: 'office' }, 200); await e.get('/files/' + open, 404); await c.get('/files/' + open, 404);
  await e.del(`/projects/${p}/documents/${d}`, {}, 403); await m.del(`/projects/${p}/documents/${d}`, {}, 200); await o.get('/files/' + open, 404);
  await m.post(`/projects/${p}/updates`, { text: 'Going well' }, 201); assert.equal((await e.get('/me/notes')).body.notes.length, 2); // two documents, no client update
});

test('suppliers: add, edit, and similar names are questioned', async () => {
  const o = await company('Shops'), p = await project(o);
  await o.post('/suppliers', { name: 'Ravi Bricks', phone: '0300 1234567' }, 201);
  await o.post('/suppliers', { name: 'ravi  bricks' }, 409);
  const near = await o.post('/suppliers', { name: 'Ravi Brick' }, 409); assert.deepEqual([near.body.error.code, near.body.error.similar], ['SIMILAR', 'Ravi Bricks']);
  await o.post('/suppliers', { name: 'Ravi Brick', sure: true }, 201);
  const line = { project: p, item: 'Bricks', unit: 'pieces', qty: 10, rate: 5 };
  await o.post('/orders', { ...line, supplierName: 'Raavi Bricks' }, 409); await o.post('/orders', { ...line, supplierName: 'RAVI BRICKS' }, 201);
  assert.equal((await o.get('/suppliers')).body.suppliers.length, 2);
  for (const phone of ['12', 'abc', '0300-12', '99999999999999999999']) await o.post('/suppliers', { name: 'Other shop', phone }, 400);
});

test('history can be filtered, and the platform admin gets news about customers only', async () => {
  const o = await company('Filter'), p = await project(o), q = await project(o, { name: 'Second' }), e = await join(o, 'engineer', [p, q]);
  await e.post(`/projects/${p}/logs`, { note: 'One' }, 201); await e.post(`/projects/${q}/logs`, { note: 'Two' }, 201);
  assert.ok((await o.get('/history?project=' + p)).body.events.every((x) => x.text.includes('Tower')));
  const mine = (await o.get(`/history?project=${q}&person=${e.id}`)).body.events; assert.deepEqual(mine.map((x) => x.text), ['Added the log for Second']);
  const boss = await User.create({ name: 'Admin', email: `admin${++n}@x.test`, passwordHash: 'x', role: 'platform_admin' });
  const before = async () => (await mongoose.connection.db.collection('notifications').find({ user: boss._id }).toArray()).map((x) => x.text);
  const c = await company('Fresh'); await project(c); await c.post('/billing/plan', { plan: 'site' }, 200); await c.post('/billing/plan', { plan: 'group' }, 200); await c.post('/billing/cancel', { cancel: true }, 200);
  const l = await company('Soon'); await Company.updateOne({ _id: l.companyId }, { trialEndsAt: new Date(Date.now() + 2 * 86400000) }); await runRenewals(); await runRenewals();
  assert.deepEqual(await before(), ['New customer: Fresh, firm plan, free trial', 'Fresh paid Rs 9,000 for Site', 'Fresh paid Rs 60,000 for Group', 'Fresh moved from Site to Group', 'Fresh cancelled its plan', 'New customer: Soon, firm plan, free trial', 'Soon: the free trial ends in 3 days']);
});

test('faulty input is refused with a clear message', async () => {
  const o = await company('Input'), p = await project(o), base = { project: p, item: 'Cement', unit: 'bags', qty: 5 };
  const no = async (url, d, words) => assert.match((await o.post(url, d, 400)).body.error.message, words, JSON.stringify(d));
  await no('/orders', { ...base, qty: 2.5 }, /whole number of bags/); await no('/orders', { ...base, qty: 0 }, /How many/); await no('/orders', { ...base, qty: -5 }, /How many/); await no('/orders', { ...base, qty: '098' }, /How many/);
  await no('/orders', { ...base, unit: '5' }, /unit from the list/); await no('/orders', { ...base, item: '12345' }, /in words/); await no('/orders', { ...base, item: '   ' }, /missing/); await no('/orders', { ...base, neededBy: '2020-01-01' }, /already passed/); await no('/orders', { ...base, neededBy: '2026-02-31' }, /date/i);
  await no('/orders', { ...base, unit: 'kg', qty: 1.23456 }, /after the point/); await no('/orders', { ...base, rate: 1.005, supplierName: 'Shop' }, /after the point/); await no('/orders', { ...base, rate: 5, supplierName: '777' }, /in words/);
  await no('/projects', { name: '123', budget }, /in words/); await no('/projects', { name: 'Ok', budget: { ...budget, labour: 1.5 } }, /whole rupees/); await no('/projects', { name: 'Ok', budget: { ...budget, labour: -1 } }, /too low/); await no('/projects', { name: 'Ok', budget, handover: '2001-01-01' }, /already passed/); await no('/projects', { name: 'Ok', budget, handover: '9999-01-01' }, /year/);
  await no('/invites', { name: 'Ali 123', email: 'a@b.pk', role: 'engineer' }, /letters only/); await no('/invites', { name: 'Ali', email: 'not-an-email', role: 'engineer' }, /email/);
  await o.post('/invites', { name: 'Electric 24', email: 'e24@b.pk', role: 'subcontractor' }, 201);
  const sign = (d) => request(app).post('/api/auth/signup').send({ company: 'Good Co', name: 'Ali Khan', email: 'ali@good.pk', password: 'password1', ...d });
  for (const d of [{ company: '...' }, { name: '12' }, { name: 'A' }, { password: 'onlyletters' }, { password: '12345678' }, { password: 'short1' }, { email: 'x@' }]) assert.equal((await sign(d)).status, 400, JSON.stringify(d));
  assert.equal((await sign({ name: 'علی خان' })).status, 201);
});

test('orders from the older version are put right at start', async () => {
  const { upgrade } = await import('../src/services/upgrade.js');
  const t = await ordered('Old', 10); await t.count(10); await t.bill({ qty: 8, rate: 100 });
  await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(t.id) }, { $set: { status: 'ready' }, $unset: { extraKept: 1, payments: 1, paidQty: 1 } });
  await upgrade(); await upgrade();
  assert.deepEqual([(await t.see()).status, (await t.see()).match.problem], ['held', 'short']);
  assert.equal((await left(t.o, t.p)).lines.materials.promised, 1000); await t.act('pay', { rest: 'wait' }); assert.equal((await t.see()).paidQty, 8);
});
