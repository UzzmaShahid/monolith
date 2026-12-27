import http from 'node:http';
import mongoose from 'mongoose';
import { app } from './app.js';
import { config } from './config.js';
import { startRealtime } from './realtime.js';
import { runRenewals } from './services/billing.js';
import { upgrade } from './services/upgrade.js';

await mongoose.connect(config.mongoUrl);
await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // unique rules must exist before the first request
await upgrade();
const server = http.createServer(app);
const io = startRealtime(server);
server.listen(config.port, () => console.log(`Monolith API on port ${config.port}`));

const renew = () => runRenewals().catch((e) => console.error('Renewals failed:', e));
renew();
const timer = setInterval(renew, 3600000);

for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, async () => {
  clearInterval(timer);
  setTimeout(() => process.exit(1), 10000).unref();
  await io.close(); // also closes the web server
  await mongoose.disconnect();
  process.exit(0);
});
