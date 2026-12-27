import { Project, Task, SiteLog, Claim, Expense, Contract, Document, Update, Order, Audit, File, CATEGORIES } from '../models/work.js';
import { User } from '../models/people.js';
import { bad, conflict, notFound, forbidden } from '../errors.js';
import { projectScope } from '../middleware/index.js';
import { budgetsFor, budgetFor } from '../services/budget.js';
import { warningsFor } from '../services/warnings.js';
import { assertRoom } from '../services/billing.js';
import { record } from '../services/audit.js';
import { attach, eraseFile } from './files.js';
import { notPast } from '../schemas.js';
import { orderView } from './orders.js';
import { changed, notify } from '../realtime.js';

const seesMoney = (u) => ['owner', 'manager'].includes(u.role);
const rs = (n) => 'Rs ' + n.toLocaleString('en-US');
const done = (p) => (p.stages.length ? Math.round((p.stages.filter((s) => s.status === 'done').length / p.stages.length) * 100) : 0);
const small = (p, b) => ({ id: p._id, name: p.name, location: p.location, handover: p.handover, status: p.status, done: done(p), ...(b ? { budget: b } : {}) });
const owners = async (company) => (await User.find({ company, role: 'owner', active: true }).select('_id').lean()).map((u) => u._id);
const membersWith = async (project, roles) => (await User.find({ _id: { $in: project.members }, active: true, role: { $in: roles } }).select('_id').lean()).map((u) => u._id);
// Who checks finished work on each site: the manager. The owner only where there is no manager.
async function managersOf(projects) {
  const all = await User.find({ _id: { $in: projects.flatMap((p) => p.members) }, role: 'manager', active: true }).select('name').lean();
  return new Map(projects.map((p) => [String(p._id), all.filter((m) => p.members.some((x) => x.equals(m._id))).map((m) => m.name)]));
}
const others = (req, ids) => ids.filter((i) => !req.user._id.equals(i));

// ---- first screen
const myTasks = (u, mine) => Task.find({ ...mine, assignee: u._id, $or: [{ done: false }, { doneAt: { $gt: new Date(Date.now() - 86400000) } }] }).populate('project', 'name').sort({ done: 1, due: 1 }).limit(20).lean();
export async function today(req, res) {
  const u = req.user;
  const projects = await Project.find({ ...projectScope(u), status: 'active' }).sort({ createdAt: 1 }).lean();
  const ids = projects.map((p) => p._id), mine = { company: u.company, project: { $in: ids } };
  if (seesMoney(u)) {
    const budgets = await budgetsFor(u.company, projects);
    const [toDecide, claims, held, ready, events, costs, problems, tasks] = await Promise.all([
      Order.find({ ...mine, status: u.role === 'owner' ? { $in: ['requested', 'checked'] } : 'requested' }).populate('project', 'name').populate('supplier', 'name').sort({ createdAt: 1 }).limit(50).lean(),
      Claim.find({ ...mine, status: u.role === 'owner' ? { $in: ['submitted', 'checked', 'approved'] } : 'submitted' }).populate('project', 'name').populate('by', 'name').sort({ createdAt: 1 }).limit(50).lean(),
      Order.find({ ...mine, $or: [{ status: 'held' }, { status: 'counted', $expr: { $gt: ['$countedQty', { $add: ['$qty', { $ifNull: ['$extraKept', 0] }] }] } }] }).populate('project', 'name').populate('supplier', 'name').sort({ updatedAt: -1 }).limit(10).lean(),
      Order.find({ ...mine, status: 'ready' }).populate('project', 'name').populate('supplier', 'name').sort({ updatedAt: -1 }).limit(10).lean(),
      Audit.find({ company: u.company, $or: [{ project: { $in: ids } }, { project: null }] }).sort({ seq: -1 }).limit(6).lean(),
      u.role === 'owner' ? Expense.find({ ...mine, status: 'waiting' }).populate('project', 'name').populate('by', 'name').sort({ createdAt: 1 }).limit(50).lean() : [],
      SiteLog.find({ ...mine, kind: 'problem', resolvedAt: null }).populate('project', 'name').populate('author', 'name').sort({ createdAt: -1 }).limit(20).lean(),
      myTasks(u, mine),
    ]);
    const managers = await managersOf(projects);
    const warnings = await warningsFor(u.company, toDecide, projects);
    const total = { left: 0, waiting: 0 };
    for (const b of budgets.values()) { total.left += b.total.left; total.waiting += b.total.waiting; }
    const saved = await Order.aggregate([{ $match: { ...mine, status: 'paid' } }, { $group: { _id: null, n: { $sum: '$saved' } } }]);
    return res.json({
      projects: projects.map((p) => small(p, budgets.get(String(p._id)))), total, saved: saved[0]?.n || 0,
      orders: toDecide.map((o) => orderView(o, u, warnings.get(String(o._id)))),
      claims: claims.map((c) => claimView(c, managers)), problems: problems.map((l) => ({ ...logView(l), project: { id: l.project._id, name: l.project.name } })), tasks: tasks.map(taskView), costs: costs.map(costView), held: held.map((o) => orderView(o, u)), ready: ready.map((o) => orderView(o, u)),
      latest: events.map((e) => ({ id: e._id, who: e.actorName, text: e.text, at: e.at, link: e.link })),
    });
  }
  if (u.role === 'engineer') {
    const [arriving, tasks] = await Promise.all([
      Order.find({ ...mine, $or: [{ status: 'approved' }, { status: { $in: ['counted', 'held'] }, $expr: { $lt: ['$countedQty', { $add: ['$qty', { $ifNull: ['$extraKept', 0] }] }] } }] }).populate('project', 'name').populate('supplier', 'name').sort({ neededBy: 1 }).limit(10).lean(),
      myTasks(u, mine),
    ]);
    return res.json({ projects: projects.map((p) => small(p)), arriving: arriving.map((o) => orderView(o, u)), tasks: tasks.map(taskView) });
  }
  if (u.role === 'subcontractor') {
    const claims = await Claim.find({ company: u.company, by: u._id }).populate('project', 'name').populate('by', 'name').sort({ createdAt: -1 }).limit(50).lean();
    const contracts = await Contract.find({ company: u.company, user: u._id }).populate('project', 'name status').lean();
    return res.json({ projects: projects.map((p) => small(p)), claims: claims.map((c) => claimView(c)), contracts: contracts.map((c) => ({ ...contractView(c), project: { id: c.project._id, name: c.project.name }, open: c.project.status === 'active' && ids.some((i) => i.equals(c.project._id)), paid: claims.filter((x) => x.status === 'paid' && x.project._id.equals(c.project._id)).reduce((n, x) => n + x.amount, 0) })) });
  }
  const updates = await Update.find(mine).populate('project', 'name').populate('by', 'name').sort({ createdAt: -1 }).limit(20).lean();
  await Update.updateMany({ _id: { $in: updates.map((x) => x._id) } }, { $addToSet: { seenBy: u._id } });
  res.json({ projects: projects.map((p) => ({ ...small(p), stages: p.stages })), updates: updates.map(updateView) });
}

// ---- projects
export async function projects(req, res) {
  const list = await Project.find(projectScope(req.user)).sort({ status: 1, createdAt: 1 }).lean();
  const b = seesMoney(req.user) ? await budgetsFor(req.user.company, list) : null;
  res.json({ projects: list.map((p) => small(p, b?.get(String(p._id)))) });
}
export async function createProject(req, res) {
  await assertRoom(req.company, 'projects');
  const { floors, ...d } = req.data;
  notPast(d.handover);
  const names = ['Foundation', 'Ground floor', ...Array.from({ length: floors - 1 }, (_, i) => `Floor ${i + 1}`), 'Finishing'];
  const p = await Project.create({ ...d, company: req.user.company, stages: names.map((name) => ({ name })) });
  await record(req.user, 'project', `Started ${p.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  changed(req.user.company, 'projects');
  res.status(201).json({ project: small(p) });
}
export async function readProject(req, res) {
  const p = req.project, u = req.user;
  await p.populate('members', 'name role active');
  const staff = ['owner', 'manager', 'engineer'].includes(u.role);
  const out = { ...small(p), stages: p.stages };
  if (staff) {
    const [tasks, logs, docs, updates] = await Promise.all([
      Task.find({ project: p._id }).populate('assignee', 'name').sort({ done: 1, due: 1 }).limit(500).lean(),
      SiteLog.find({ project: p._id }).populate('author', 'name').sort({ createdAt: -1 }).limit(20).lean(),
      Document.find({ project: p._id, ...(u.role === 'engineer' ? { see: { $ne: 'office' } } : {}) }).populate('by', 'name').sort({ createdAt: -1 }).limit(100).lean(),
      Update.find({ project: p._id }).populate('by', 'name').sort({ createdAt: -1 }).limit(10).lean(),
    ]);
    Object.assign(out, { tasks: tasks.map(taskView), logs: logs.map(logView), documents: docs.map(docView), updates: updates.map(updateView), members: p.members.filter((m) => m.active).map((m) => ({ id: m._id, name: m.name, role: m.role })) });
  } else {
    const docs = await Document.find({ project: p._id, $or: [{ see: 'everyone' }, { see: null, shared: true }] }).populate('by', 'name').sort({ createdAt: -1 }).limit(100).lean();
    out.documents = docs.map(docView);
  }
  if (seesMoney(u)) {
    out.budget = await budgetFor(u.company, p);
    out.expenses = (await Expense.find({ project: p._id }).populate('by', 'name').sort({ createdAt: -1 }).limit(20).lean()).map(costView);
    const [contracts, paid] = await Promise.all([Contract.find({ project: p._id }).lean(), Claim.aggregate([{ $match: { project: p._id, status: 'paid' } }, { $group: { _id: '$by', n: { $sum: '$amount' } } }])]);
    out.contracts = p.members.filter((m) => m.role === 'subcontractor' && m.active).map((m) => { const c = contracts.find((x) => x.user.equals(m._id)); return { user: m._id, name: m.name, ...(c ? contractView(c) : { amount: 0 }), paid: paid.find((x) => x._id.equals(m._id))?.n || 0 }; });
  }
  res.json({ project: out });
}
export async function editProject(req, res) {
  const p = req.project, d = req.data;
  notPast(d.handover, p.handover);
  if (d.status === 'active' && p.status === 'finished') await assertRoom(req.company, 'projects');
  if (d.members) {
    const n = await User.countDocuments({ _id: { $in: d.members }, company: p.company, role: { $nin: ['owner', 'platform_admin'] } });
    if (n !== new Set(d.members).size) throw bad('Choose people from the list');
  }
  const budgetChanged = d.budget && CATEGORIES.some((c) => d.budget[c] !== p.budget[c]);
  p.set(d);
  await p.save();
  await record(req.user, 'project', budgetChanged ? `Changed the budget of ${p.name} to ${rs(CATEGORIES.reduce((s, c) => s + p.budget[c], 0))}` : d.status === 'finished' ? `Finished ${p.name}` : `Changed ${p.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  changed(p.company, 'projects');
  res.json({ ok: true });
}
export async function editStage(req, res) {
  const s = req.project.stages.id(req.params.stageid);
  if (!s) throw notFound();
  if (req.user.role === 'engineer' && [s.status, req.data.status].includes('done')) throw forbidden('Only the manager or owner decides that a floor is done');
  s.status = req.data.status;
  await req.project.save();
  await record(req.user, 'project', `${s.name}: ${{ todo: 'not started', doing: 'in progress', done: 'done' }[s.status]}`, { project: req.project._id, link: siteLink(req.project._id, s._id) });
  changed(req.user.company, 'projects');
  res.json({ ok: true });
}

// Floors can be added or removed while building, but not once work on them has started.
export async function addFloor(req, res) {
  const p = req.project, name = req.data.name;
  if (p.stages.length >= 130) throw bad('That is too many floors');
  if (p.stages.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw bad('There is already one with this name');
  const at = p.stages.at(-1)?.name === 'Finishing' ? p.stages.length - 1 : p.stages.length;
  p.stages.splice(at, 0, { name });
  await p.save();
  await record(req.user, 'project', `Added ${name} to ${p.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  changed(p.company, 'projects');
  res.status(201).json({ ok: true });
}
export async function removeFloor(req, res) {
  const p = req.project, s = p.stages.id(req.params.stageid);
  if (!s) throw notFound();
  if (s.status !== 'todo' || (await Task.exists({ project: p._id, stage: s._id }))) throw conflict('Work has started here, so it cannot be removed');
  if (p.stages.length === 1) throw conflict('A site needs at least one floor');
  const name = s.name; s.deleteOne();
  await p.save();
  await record(req.user, 'project', `Removed ${name} from ${p.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  changed(p.company, 'projects');
  res.json({ ok: true });
}

// ---- tasks
const siteLink = (project, floor) => `/app/projects/${project}${floor ? `?floor=${floor}` : ''}`;
async function canDo(project, person) {
  if (person && (!project.members.some((m) => m.equals(person)) || !(await User.exists({ _id: person, active: true, role: { $in: ['manager', 'engineer'] } })))) throw bad('Choose a person from this project');
}
const taskView = (t) => ({ id: t._id, title: t.title, stage: t.stage, due: t.due, done: t.done, assignee: t.assignee?.name, assigneeId: t.assignee?._id, project: t.project?.name ? { id: t.project._id, name: t.project.name } : undefined });
export async function createTask(req, res) {
  const d = req.data;
  if (!req.project.stages.id(d.stage)) throw bad('Choose a floor from the list');
  await canDo(req.project, d.assignee); notPast(d.due);
  await Task.create({ ...d, company: req.user.company, project: req.project._id });
  await record(req.user, 'task', `Added task: ${d.title}`, { project: req.project._id, link: `/app/projects/${req.project._id}` });
  if (d.assignee) await notify(others(req, [d.assignee]), `${req.project.name}, ${req.project.stages.id(d.stage).name}: new task, ${d.title}`, siteLink(req.project._id, d.stage));
  changed(req.user.company, 'projects');
  res.status(201).json({ ok: true });
}
export async function editTask(req, res) {
  const t = await Task.findOne({ _id: req.params.id, company: req.user.company });
  const p = t && (await Project.findOne({ _id: t.project, ...projectScope(req.user) }));
  if (!p) throw notFound();
  const d = req.data, was = t.title;
  if (req.user.role === 'engineer') {
    if (Object.keys(d).some((k) => k !== 'done')) throw forbidden('Only the manager or owner can change a task');
    if (t.assignee && !t.assignee.equals(req.user._id)) throw forbidden('This task belongs to somebody else');
  }
  if (d.stage && !p.stages.id(d.stage)) throw bad('Choose a floor from the list');
  if (d.assignee && !t.assignee?.equals(d.assignee)) await canDo(p, d.assignee);
  notPast(d.due, t.due);
  const passed = d.assignee && !t.assignee?.equals(d.assignee);
  if (d.title) t.title = d.title;
  if (d.stage) t.stage = d.stage;
  if (d.assignee !== undefined) t.assignee = d.assignee || undefined;
  if (d.due !== undefined) t.due = d.due || undefined;
  if (d.done !== undefined) { t.done = d.done; t.doneAt = t.done ? new Date() : undefined; }
  await t.save();
  const text = d.done !== undefined ? `${t.done ? 'Finished' : 'Reopened'}: ${t.title}` : `Changed task: ${was}${was !== t.title ? ` to ${t.title}` : ''}`;
  await record(req.user, 'task', text, { project: p._id, link: siteLink(p._id, t.stage) });
  if (passed) await notify(others(req, [t.assignee]), `${p.name}, ${p.stages.id(t.stage)?.name}: new task, ${t.title}`, siteLink(p._id, t.stage));
  changed(req.user.company, 'projects');
  res.json({ ok: true });
}
export async function removeTask(req, res) {
  const t = await Task.findOne({ _id: req.params.id, company: req.user.company });
  if (!t || !(await Project.exists({ _id: t.project, ...projectScope(req.user) }))) throw notFound();
  await t.deleteOne();
  await record(req.user, 'task', `Removed task: ${t.title}`, { project: t.project, link: siteLink(t.project, t.stage) });
  changed(req.user.company, 'projects');
  res.json({ ok: true });
}

// ---- site logs and problems
const logView = (l) => ({ id: l._id, kind: l.kind, note: l.note, workers: l.workers, weather: l.weather, photos: l.photos, by: l.author?.name, at: l.createdAt, resolvedAt: l.resolvedAt });
export async function createLog(req, res) {
  const d = req.data, p = req.project;
  await attach(d.photos, req.user, p._id);
  await SiteLog.create({ ...d, company: p.company, project: p._id, author: req.user._id });
  await record(req.user, 'log', d.kind === 'problem' ? `Reported a problem at ${p.name}` : `Added the log for ${p.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  if (d.kind === 'problem') await notify(others(req, [...(await owners(p.company)), ...(await membersWith(p, ['manager']))]), `Problem at ${p.name}: ${d.note.slice(0, 80)}`, `/app/projects/${p._id}`);
  changed(p.company, 'projects');
  res.status(201).json({ ok: true });
}
export async function resolveLog(req, res) {
  const l = await SiteLog.findOne({ _id: req.params.id, company: req.user.company, kind: 'problem', resolvedAt: null });
  if (!l || !(await Project.exists({ _id: l.project, ...projectScope(req.user) }))) throw notFound();
  l.resolvedAt = new Date(); await l.save();
  await record(req.user, 'log', `Solved: ${l.note.slice(0, 80)}`, { project: l.project, link: `/app/projects/${l.project}` });
  await notify(others(req, [l.author]), `${(await Project.findById(l.project).select('name').lean()).name}: solved, ${l.note.slice(0, 80)}`, `/app/projects/${l.project}`);
  changed(req.user.company, 'projects');
  res.json({ ok: true });
}

// ---- subcontractor claims
const claimView = (c, managers) => ({ waitingFor: c.status === 'submitted' ? managers?.get(String(c.project?._id))?.join(' or ') || undefined : undefined, id: c._id, title: c.title, amount: c.amount, status: c.status, photos: c.photos, by: c.by?.name, at: c.createdAt, project: c.project?.name ? { id: c.project._id, name: c.project.name } : undefined, reason: c.status === 'rejected' ? c.steps.at(-1)?.text : undefined });
export async function claims(req, res) {
  const u = req.user;
  const projects = await Project.find(projectScope(u)).select('members').lean(), managers = u.role === 'subcontractor' ? null : await managersOf(projects);
  const q = u.role === 'subcontractor' ? { company: u.company, by: u._id } : { company: u.company, project: { $in: projects.map((p) => p._id) } };
  res.json({ claims: (await Claim.find(q).populate('project', 'name').populate('by', 'name').sort({ createdAt: -1 }).limit(200).lean()).map((c) => claimView(c, managers)) });
}
export async function createClaim(req, res) {
  const d = req.data, u = req.user;
  const p = await Project.findOne({ _id: d.project, status: 'active', ...projectScope(u) });
  if (!p) throw bad('Choose a project from the list');
  const agreed = await Contract.findOne({ project: p._id, user: u._id }).lean();
  if (!agreed) throw conflict('The owner has to set your agreed price for this site first', 'NO_CONTRACT');
  await attach(d.photos, u, p._id);
  // Taken in one step, so two claims sent together cannot both fit into the last rupees.
  const fits = await Contract.findOneAndUpdate({ _id: agreed._id, $expr: { $lte: [{ $add: ['$claimed', d.amount] }, '$amount'] } }, { $inc: { claimed: d.amount } });
  if (!fits) throw conflict(`Only ${rs(Math.max(0, agreed.amount - agreed.claimed))} is left in your agreed price`, 'OVER_CONTRACT');
  let c;
  try { c = await Claim.create({ ...d, company: u.company, by: u._id, steps: [{ status: 'submitted', by: u._id, at: new Date() }] }); }
  catch (e) { await Contract.updateOne({ _id: agreed._id }, { $inc: { claimed: -d.amount } }); throw e; }
  await record(u, 'claim', `Claimed ${rs(c.amount)} for ${c.title}`, { project: p._id, link: '/app/claims' });
  await notify([...(await owners(u.company)), ...(await membersWith(p, ['manager']))], `${p.name}: ${u.name} claimed ${rs(c.amount)} for ${c.title}`, '/app/claims');
  changed(u.company, 'claims');
  res.status(201).json({ ok: true });
}
export async function moveClaim(req, res) {
  const u = req.user, to = req.params.step;
  const flow = { check: ['submitted', 'checked', ['owner', 'manager']], approve: ['checked', 'approved', ['owner']], pay: ['approved', 'paid', ['owner']], reject: [null, 'rejected', ['owner', 'manager']] }[to];
  if (!flow) throw notFound();
  if (!flow[2].includes(u.role)) throw forbidden();
  const c = await Claim.findOne({ _id: req.params.id, company: u.company });
  if (!c) throw notFound();
  const p = await Project.findOne({ _id: c.project, ...projectScope(u) }).lean();
  if (!p) throw notFound();
  const from = flow[0] ? [flow[0]] : u.role === 'owner' ? ['submitted', 'checked'] : ['submitted'];
  if (!from.includes(c.status)) throw conflict('This claim has already moved on. Reload the page.', 'CHANGED');
  if (to === 'check' && u.role === 'owner') {
    const names = (await managersOf([p])).get(String(p._id));
    if (names.length) throw conflict(`${names.join(' or ')} checks the work first`, 'MANAGER_FIRST');
  }
  const agreed = await Contract.findOne({ project: c.project, user: c.by }).lean();
  // Money in a contract was already counted when the price was agreed.
  if (to === 'approve' && !agreed && !req.data.evenIfOver) {
    const b = await budgetFor(u.company, p);
    const left = Math.min(b.lines.subcontractors.left, b.total.left);
    if (left - c.amount < 0) throw conflict(`This goes ${rs(c.amount - left)} over the budget.`, 'OVER_BUDGET');
  }
  c.status = flow[1];
  c.steps.push({ status: c.status, by: u._id, at: new Date(), text: req.data.reason || '' });
  await c.save();
  if (to === 'reject' && agreed) await Contract.updateOne({ _id: agreed._id }, { $inc: { claimed: -c.amount } });
  const word = { checked: 'Checked', approved: 'Approved', paid: 'Paid', rejected: 'Rejected' }[c.status];
  await record(u, 'claim', `${word} ${rs(c.amount)} for ${c.title}`, { project: c.project, link: '/app/claims' });
  await notify([c.by, ...(['checked', 'rejected'].includes(c.status) ? others(req, await owners(u.company)) : [])], `${p.name}: ${word.toLowerCase()} ${c.title}, ${rs(c.amount)}${c.status === 'rejected' && req.data.reason ? `. ${req.data.reason}` : ''}`, '/app/claims');
  changed(u.company, 'claims');
  res.json({ ok: true });
}

// ---- wages and other costs
const costView = (e) => ({ id: e._id, title: e.title, category: e.category, amount: e.amount, status: e.status || 'approved', by: e.by?.name, at: e.createdAt, project: e.project?.name ? { id: e.project._id, name: e.project.name } : undefined });
export async function createExpense(req, res) {
  const own = req.user.role === 'owner', d = req.data, p = req.project;
  await Expense.create({ ...d, company: req.user.company, project: p._id, by: req.user._id, status: own ? 'approved' : 'waiting' });
  await record(req.user, 'expense', `${own ? 'Added' : 'Asked for'} ${rs(d.amount)}: ${d.title}`, { project: p._id, link: `/app/projects/${p._id}` });
  if (!own) await notify(await owners(p.company), `${p.name}: waiting for you, ${d.title}, ${rs(d.amount)}`, '/app');
  changed(req.user.company, 'projects');
  res.status(201).json({ ok: true });
}
export async function decideExpense(req, res) {
  const e = await Expense.findOne({ _id: req.params.id, company: req.user.company });
  if (!e) throw notFound();
  if (e.status !== 'waiting') throw conflict('This was already decided. Reload the page.', 'CHANGED');
  const yes = req.params.step === 'approve';
  if (!yes && req.params.step !== 'reject') throw notFound();
  if (yes && !req.data.evenIfOver) {
    const b = await budgetFor(req.user.company, await Project.findById(e.project).lean());
    const left = Math.min(b.lines[e.category].left, b.total.left);
    if (left < e.amount) throw conflict(`This goes ${rs(e.amount - left)} over the budget.`, 'OVER_BUDGET');
  }
  e.status = yes ? 'approved' : 'rejected';
  await e.save();
  await record(req.user, 'expense', `${yes ? 'Approved' : 'Rejected'} ${rs(e.amount)}: ${e.title}`, { project: e.project, link: `/app/projects/${e.project}` });
  await notify(others(req, [e.by]), `${(await Project.findById(e.project).select('name').lean()).name}: ${yes ? 'approved' : 'rejected'} ${e.title}, ${rs(e.amount)}`, `/app/projects/${e.project}`);
  changed(req.user.company, 'projects');
  res.json({ ok: true });
}

// ---- the price agreed with a subcontractor
const contractView = (c) => ({ title: c.title, amount: c.amount, claimed: c.claimed, left: c.amount - c.claimed });
export async function setContract(req, res) {
  const p = req.project, d = req.data;
  const person = await User.findOne({ _id: d.user, company: p.company, role: 'subcontractor' });
  if (!person || !p.members.some((m) => m.equals(person._id))) throw bad('Choose a subcontractor from this site');
  const old = await Contract.findOne({ project: p._id, user: person._id }).lean();
  // Claims made before a price was agreed count towards it.
  const [sum] = await Claim.aggregate([{ $match: { project: p._id, by: person._id, status: { $ne: 'rejected' } } }, { $group: { _id: null, n: { $sum: '$amount' } } }]);
  const claimed = sum?.n || 0;
  if (d.amount < claimed) throw conflict(`They already claimed ${rs(claimed)}, so the price cannot be lower`);
  if (!d.evenIfOver) {
    const b = await budgetFor(p.company, p);
    const extra = old ? d.amount - old.amount : d.amount - claimed, left = Math.min(b.lines.subcontractors.left, b.total.left);
    if (extra > left) throw conflict(`This goes ${rs(extra - left)} over the budget.`, 'OVER_BUDGET');
  }
  if (old) {
    const done = await Contract.updateOne({ _id: old._id, claimed: { $lte: d.amount } }, { title: d.title, amount: d.amount });
    if (!done.matchedCount) throw conflict('A new claim just came in. Try again.', 'CHANGED');
  } else await Contract.create({ company: p.company, project: p._id, user: person._id, title: d.title, amount: d.amount, claimed });
  await record(req.user, 'claim', old ? `Changed the price with ${person.name} from ${rs(old.amount)} to ${rs(d.amount)}` : `Agreed ${rs(d.amount)} with ${person.name}: ${d.title}`, { project: p._id, link: `/app/projects/${p._id}` });
  await notify([person._id], `Agreed price at ${p.name}: ${rs(d.amount)}`, '/app');
  changed(p.company, 'claims');
  res.json({ ok: true });
}

// ---- documents and client updates
const seenBy = (d) => d.see || (d.shared ? 'everyone' : 'team');
const docView = (d) => ({ id: d._id, name: d.name, file: d.file, see: seenBy(d), by: d.by?.name, at: d.createdAt });
export async function createDocument(req, res) {
  const d = req.data, p = req.project;
  await attach([d.file], req.user, p._id, { shared: d.see === 'everyone', office: d.see === 'office', imagesOnly: false });
  await Document.create({ ...d, shared: d.see === 'everyone', company: p.company, project: p._id, by: req.user._id });
  await record(req.user, 'document', `Added ${d.name} for ${SEE[d.see]}`, { project: p._id, link: `/app/projects/${p._id}` });
  await tellAboutDocument(req, p, d.name, d.see);
  changed(p.company, 'projects');
  res.status(201).json({ ok: true });
}
const SEE = { office: 'the office only', team: 'the team', everyone: 'everyone' };
async function tellAboutDocument(req, p, name, see) {
  const staff = [...(await owners(p.company)), ...(await membersWith(p, see === 'office' ? ['manager'] : ['manager', 'engineer']))];
  await notify(others(req, staff), `${p.name}: new document, ${name}`, `/app/projects/${p._id}`);
  if (see === 'everyone') await notify(await membersWith(p, ['client', 'subcontractor']), `${p.name}: new document, ${name}`, '/app');
}
async function oneDocument(req) {
  const d = await Document.findOne({ _id: req.params.docid, project: req.project._id });
  if (!d) throw notFound();
  return d;
}
export async function editDocument(req, res) {
  const d = await oneDocument(req), was = seenBy(d), see = req.data.see, order = ['office', 'team', 'everyone'], p = req.project;
  Object.assign(d, { see, shared: see === 'everyone' });
  await d.save();
  await File.updateOne({ _id: d.file }, { shared: see === 'everyone', office: see === 'office' });
  await record(req.user, 'document', `${d.name} is now for ${SEE[see]}`, { project: p._id, link: `/app/projects/${p._id}` });
  if (order.indexOf(see) > order.indexOf(was)) await tellAboutDocument(req, p, d.name, see);
  changed(p.company, 'projects');
  res.json({ ok: true });
}
export async function removeDocument(req, res) {
  const d = await oneDocument(req), p = req.project;
  await d.deleteOne(); await eraseFile(d.file);
  await record(req.user, 'document', `Removed the document ${d.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  changed(p.company, 'projects');
  res.json({ ok: true });
}
const updateView = (x) => ({ id: x._id, text: x.text, photos: x.photos, by: x.by?.name, at: x.createdAt, seen: x.seenBy.length, project: x.project?.name ? { id: x.project._id, name: x.project.name } : undefined });
export async function createUpdate(req, res) {
  const d = req.data, p = req.project;
  await attach(d.photos, req.user, p._id, { shared: true });
  await Update.create({ ...d, company: p.company, project: p._id, by: req.user._id });
  await record(req.user, 'update', `Updated the client of ${p.name}`, { project: p._id, link: `/app/projects/${p._id}` });
  await notify(await membersWith(p, ['client']), `News from ${p.name}`, '/app');
  changed(p.company, 'projects');
  res.status(201).json({ ok: true });
}

// ---- spreadsheet of every rupee
export async function report(req, res) {
  const p = req.project;
  const [orders, claims, expenses] = await Promise.all([
    Order.find({ project: p._id }).populate('supplier', 'name').sort({ number: 1 }).lean(),
    Claim.find({ project: p._id }).populate('by', 'name').sort({ createdAt: 1 }).lean(),
    Expense.find({ project: p._id }).sort({ createdAt: 1 }).lean(),
  ]);
  const rows = [['Type', 'Date', 'Number', 'What', 'Who', 'Status', 'Ordered', 'Counted', 'Billed', 'Approved Rs', 'Paid Rs', 'Saved Rs']];
  const day = (d) => d.toISOString().slice(0, 10);
  for (const o of orders) rows.push(['Order', day(o.createdAt), o.number, `${o.item} (${o.unit})`, o.supplier?.name, o.status, o.qty + (o.extraKept || 0), o.countedQty, o.payments?.length ? o.payments.reduce((n, x) => n + x.billQty, 0) + (o.status !== 'paid' ? o.bill?.qty || 0 : 0) : o.bill?.qty, ['requested', 'checked', 'rejected', 'cancelled'].includes(o.status) ? 0 : o.amount, o.paidAmount, o.saved]);
  for (const c of claims) rows.push(['Claim', day(c.createdAt), '', c.title, c.by?.name, c.status, '', '', '', ['approved', 'paid'].includes(c.status) ? c.amount : 0, c.status === 'paid' ? c.amount : 0, 0]);
  for (const e of expenses) rows.push(['Expense', day(e.createdAt), '', e.title, e.category, e.status || 'approved', '', '', '', (e.status || 'approved') === 'approved' ? e.amount : 0, (e.status || 'approved') === 'approved' ? e.amount : 0, 0]);
  // A leading ' stops spreadsheet programs from running text that looks like a formula.
  const cell = (v) => { let s = v === undefined || v === null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(p.name)}.csv` });
  res.send('\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'));
}
