import { Router } from 'express';
import multer from 'multer';
import * as s from './schemas.js';
import * as a from './controllers/auth.js';
import * as c from './controllers/company.js';
import * as o from './controllers/orders.js';
import * as w from './controllers/work.js';
import * as f from './controllers/files.js';
import { auth, allow, body, ids, paidUp, project, loginLimit, openLimit, userLimit } from './middleware/index.js';

/* Every address of the API, with who may use it. */
export const api = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
const owner = allow('owner'), office = allow('owner', 'manager'), staff = allow('owner', 'manager', 'engineer'), sub = allow('subcontractor'), admin = allow('platform_admin');
const tenant = allow('owner', 'manager', 'engineer', 'subcontractor', 'client');

// open to everyone
api.post('/auth/signup', openLimit, body(s.signup), a.signup);
api.post('/auth/login', loginLimit, body(s.login), a.login);
api.post('/auth/demo', openLimit, body(s.demo), a.demo);
api.post('/auth/logout', a.logout);
api.get('/auth/options', a.options);
api.post('/auth/forgot', openLimit, body(s.forgot), a.forgot);
api.post('/auth/reset', openLimit, body(s.reset), a.reset);
api.get('/invites/:token', openLimit, a.readInvite);
api.post('/invites/:token', openLimit, body(s.accept), a.acceptInvite);

api.use(auth, userLimit);
api.get('/me', a.me);
api.patch('/me', body(s.me), a.editMe);
api.post('/me/password', loginLimit, body(s.changePassword), a.changePassword);
api.get('/me/socket', a.socketTicket);
api.get('/me/notes', a.notes);
api.post('/me/notes/read', a.readNotes);

// platform admin
api.get('/admin', admin, c.adminOverview);
api.patch('/admin/companies/:id', ids, admin, body(s.adminCompany), c.adminCompany);
api.post('/admin/companies/:id/retry', ids, admin, body(s.token), c.adminRetry);

// plan and billing stay open when a plan has ended
api.get('/billing', owner, c.billing);
api.post('/billing/plan', owner, body(s.plan), c.choosePlan);
api.post('/billing/cancel', owner, body(s.cancel), c.cancelPlan);

api.use(tenant, paidUp);
api.get('/today', w.today);

api.get('/team', office, c.team);
api.post('/invites', office, body(s.invite), c.invite);
api.delete('/invites/:id', ids, owner, c.cancelInvite);
api.patch('/team/:id', ids, owner, body(s.member), c.editMember);
api.patch('/company', owner, body(s.company), c.editCompany);
api.get('/suppliers', office, c.suppliers);
api.post('/suppliers', office, body(s.supplierForm), c.addSupplier);
api.patch('/suppliers/:id', ids, office, body(s.supplierForm), c.editSupplier);
api.get('/history', owner, c.history);
api.get('/history/verify', owner, c.verifyHistory);

api.get('/projects', w.projects);
api.post('/projects', owner, body(s.project), w.createProject);
api.get('/projects/:id', ids, project, w.readProject);
api.patch('/projects/:id', ids, owner, project, body(s.projectEdit), w.editProject);
api.patch('/projects/:id/stages/:stageid', ids, staff, project, body(s.stage), w.editStage);
api.post('/projects/:id/tasks', ids, office, project, body(s.task), w.createTask);
api.post('/projects/:id/logs', ids, staff, project, body(s.siteLog), w.createLog);
api.post('/projects/:id/expenses', ids, office, project, body(s.expense), w.createExpense);
api.post('/expenses/:id/:step', ids, owner, body(s.approve), w.decideExpense);
api.put('/projects/:id/contracts', ids, owner, project, body(s.contract), w.setContract);
api.post('/projects/:id/stages', ids, owner, project, body(s.floor), w.addFloor);
api.delete('/projects/:id/stages/:stageid', ids, owner, project, w.removeFloor);
api.post('/projects/:id/documents', ids, office, project, body(s.document), w.createDocument);
api.patch('/projects/:id/documents/:docid', ids, office, project, body(s.documentEdit), w.editDocument);
api.delete('/projects/:id/documents/:docid', ids, office, project, w.removeDocument);
api.post('/projects/:id/updates', ids, office, project, body(s.update), w.createUpdate);
api.get('/projects/:id/report.csv', ids, office, project, w.report);
api.patch('/tasks/:id', ids, staff, body(s.taskEdit), w.editTask);
api.delete('/tasks/:id', ids, office, w.removeTask);
api.post('/logs/:id/resolve', ids, office, w.resolveLog);

// the order chain: asked, checked, approved, counted, billed, paid
api.get('/orders', staff, o.list);
api.post('/orders', staff, body(s.order), o.create);
api.get('/orders/:id', ids, staff, o.read);
api.patch('/orders/:id', ids, staff, body(s.orderEdit), o.edit);
api.post('/orders/:id/cancel', ids, staff, body(s.cancelOrder), o.cancel);
api.post('/orders/:id/fix-count', ids, staff, body(s.fixCount), o.fixCount);
api.post('/orders/:id/check', ids, office, body(s.check), o.check);
api.post('/orders/:id/approve', ids, owner, body(s.approve), o.approve);
api.post('/orders/:id/reject', ids, office, body(s.reason), o.reject);
api.post('/orders/:id/count', ids, staff, body(s.count), o.count);
api.post('/orders/:id/bill', ids, office, body(s.bill), o.bill);
api.post('/orders/:id/pay', ids, owner, body(s.pay), o.pay);
api.post('/orders/:id/extra', ids, owner, body(s.extra), o.decideExtra);
api.post('/orders/:id/price', ids, owner, body(s.newPrice), o.newPrice);
api.post('/orders/:id/close', ids, owner, body(s.cancelOrder), o.close);
api.post('/orders/:id/chase', ids, office, body(s.chase), o.chase);

api.get('/claims', allow('owner', 'manager', 'subcontractor'), w.claims);
api.post('/claims', sub, body(s.claim), w.createClaim);
api.post('/claims/:id/:step', ids, office, body(s.approve.extend(s.reason.shape)), w.moveClaim);

api.post('/files', upload.single('file'), f.upload);
api.get('/files/:id', ids, f.readFile);
