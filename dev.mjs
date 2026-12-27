/* Starts the API and the website together. Ctrl+C stops both. */
import { spawn } from 'node:child_process';
const run = (dir) => spawn('npm run dev', { cwd: dir, shell: true, stdio: 'inherit' });
const both = [run('server'), run('web')];
for (const p of both) p.on('exit', (code) => { if (code) console.log('One part stopped. Read the message above.'); });
process.on('SIGINT', () => setTimeout(() => process.exit(0), 500));
