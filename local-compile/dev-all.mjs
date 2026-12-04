// starts the local compile server and the app together: pnpm dev:local
// (or: node local-compile/dev-all.mjs). ctrl+c stops both.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const children = [
  spawn(process.execPath, [path.join(root, 'local-compile', 'server.mjs')], { cwd: root, stdio: 'inherit' }),
  // vite is started through node so it works without a shell on any platform
  spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'dev', '--host', '127.0.0.1', '--port', '5173'], { cwd: root, stdio: 'inherit' })
];

function stop() { for (const c of children) { try { c.kill(); } catch { /* already gone */ } } }
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
for (const c of children) c.on('exit', code => { stop(); process.exit(code ?? 0); });
