import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { config } from '../config.js';
import { User, Company } from '../models/people.js';
import { Project } from '../models/work.js';
import { ApiError, forbidden, notFound } from '../errors.js';

export const COOKIE = 'monolith_session';
export const signSession = (user) => jwt.sign({ v: user.tokenVersion }, config.jwtSecret, { subject: String(user._id), audience: 'session', expiresIn: '7d' });
export function setSession(res, user) {
  res.cookie(COOKIE, signSession(user), { httpOnly: true, sameSite: 'lax', secure: config.prod && !process.env.ALLOW_HTTP, maxAge: 7 * 86400000, path: '/' });
}

// Who is asking? The person is read from the database each time, so removing someone works at once.
export async function auth(req, res, next) {
  const header = req.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[COOKIE];
  let claims;
  try { claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], audience: 'session' }); }
  catch { throw new ApiError(401, 'LOGIN', 'Please log in'); }
  const user = await User.findById(claims.sub);
  if (!user || !user.active || user.tokenVersion !== claims.v) throw new ApiError(401, 'LOGIN', 'Please log in');
  req.user = user;
  if (user.company) {
    req.company = await Company.findById(user.company);
    if (!req.company) throw new ApiError(401, 'LOGIN', 'Please log in');
  }
  next();
}

export const allow = (...roles) => (req, res, next) => { if (!roles.includes(req.user.role)) throw forbidden(); next(); };

// A company that stopped paying can still read everything, but not add or change anything.
export function paidUp(req, res, next) {
  if (req.method !== 'GET' && ['suspended', 'cancelled'].includes(req.company?.status)) throw new ApiError(402, 'PLAN_ENDED', 'Your plan has ended. Choose a plan to continue.');
  next();
}

// Browsers send Origin on every change. Refuse changes that come from another website.
export function sameSite(req, res, next) {
  const origin = req.get('origin');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !origin || config.origins.includes(origin)) return next();
  throw forbidden('This request came from another website');
}

export const body = (schema) => (req, res, next) => { req.data = schema.parse(req.body ?? {}); next(); };
export function ids(req, res, next) {
  for (const [k, v] of Object.entries(req.params)) if (k.endsWith('id') && !mongoose.isValidObjectId(v)) throw notFound();
  next();
}

// Projects this person may see. Every query about work goes through here.
export const projectScope = (user) => (user.role === 'owner' ? { company: user.company } : { company: user.company, members: user._id });
export async function project(req, res, next) {
  req.project = await Project.findOne({ _id: req.params.id, ...projectScope(req.user) });
  if (!req.project) throw notFound('Project not found');
  next();
}

const limited = (max, minutes, key) => rateLimit({
  windowMs: minutes * 60000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: key,
  skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_LIMITS,
  handler: () => { throw new ApiError(429, 'SLOW_DOWN', 'Too many tries. Wait a few minutes.'); },
});
export const loginLimit = limited(10, 15, (req) => String(req.body?.email || '').toLowerCase() + ipKeyGenerator(req.ip));
export const openLimit = limited(100, 15, (req) => ipKeyGenerator(req.ip));
// A whole office shares one internet address, so people who are logged in are counted one by one.
export const userLimit = limited(600, 1, (req) => String(req.user._id));
export const apiLimit = limited(6000, 1, (req) => ipKeyGenerator(req.ip));

export function errors(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) {
    const i = err.issues[0];
    return res.status(400).json({ error: { code: 'CHECK_FORM', message: i.message, field: i.path.join('.') } });
  }
  if (err instanceof ApiError) return res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
  if (err.name === 'VersionError') return res.status(409).json({ error: { code: 'CHANGED', message: 'Someone changed this just now. Reload and try again.' } });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: { code: 'CHECK_FORM', message: 'Something in the form is not right' } });
  if (err.code === 11000) return res.status(409).json({ error: { code: 'EXISTS', message: 'That already exists' } });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: { code: 'TOO_BIG', message: 'Files can be up to 8 MB' } });
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large' || err.name === 'MulterError') return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'The request could not be read' } });
  console.error(err);
  res.status(500).json({ error: { code: 'SERVER', message: 'Something went wrong. Try again.' } });
}
