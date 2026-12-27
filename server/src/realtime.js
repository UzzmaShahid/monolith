import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { Notification, User } from './models/people.js';

let io = null;
export function startRealtime(http) {
  io = new Server(http, { cors: { origin: config.origins } });
  io.use((socket, next) => {
    try {
      const t = jwt.verify(socket.handshake.auth?.ticket, config.jwtSecret, { algorithms: ['HS256'], audience: 'socket' });
      socket.join(`user:${t.sub}`);
      if (t.company) socket.join(`company:${t.company}`);
      next();
    } catch { next(new Error('Not logged in')); }
  });
  return io;
}
// Only says that something changed. The browser then asks the API, which checks what that person may see.
export const changed = (company, what) => io?.to(`company:${company}`).emit('changed', what);

export async function notify(users, text, link) {
  const ids = [...new Set(users.filter(Boolean).map(String))];
  if (!ids.length) return;
  await Notification.insertMany(ids.map((user) => ({ user, text, link })));
  for (const u of ids) io?.to(`user:${u}`).emit('note', { text, link });
}

// News for the people who run Monolith itself: customers and payments, never what happens inside a company.
export async function notifyAdmins(text) {
  await notify((await User.find({ role: 'platform_admin', active: true }).select('_id').lean()).map((u) => u._id), text, '/admin');
}
