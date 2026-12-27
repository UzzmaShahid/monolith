/* Run once: node setup.mjs   Writes the settings files with fresh random secrets. Existing files are left alone. */
import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
const secret = () => randomBytes(32).toString('hex');
const write = (file, text) => { if (existsSync(file)) return console.log(`kept ${file}`); writeFileSync(file, text); console.log(`made ${file}`); };
const fill = (file) => readFileSync(file, 'utf8').replace('change-me-too', secret()).replace('change-me', secret());
write('server/.env', fill('server/.env.example'));
write('web/.env.local', readFileSync('web/.env.example', 'utf8'));
