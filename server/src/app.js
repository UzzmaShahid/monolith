import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { config } from './config.js';
import { api } from './routes.js';
import { apiLimit, errors, sameSite } from './middleware/index.js';

export const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors({ origin: config.origins, credentials: true }));
app.use(compression());

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.get('/readyz', (req, res) => { const ok = mongoose.connection.readyState === 1; res.status(ok ? 200 : 503).json({ ok }); });

app.use('/api', apiLimit, sameSite, express.json({ limit: '200kb' }), cookieParser(), (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, api);
app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
app.use(errors);
