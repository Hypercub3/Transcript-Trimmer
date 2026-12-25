import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: true, cwd: rootDir, ...opts });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

function waitForUrl(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error(`Timed out waiting for ${url}`));
          } else {
            setTimeout(check, 250);
          }
        });
    };
    check();
  });
}

await run('node', ['scripts/build-electron.mjs']);

const vite = spawn('npx', ['vite'], { stdio: 'inherit', shell: true, cwd: rootDir });

try {
  await waitForUrl('http://localhost:5173');
  const electronProc = spawn('npx', ['electron', '.'], {
    stdio: 'inherit',
    shell: true,
    cwd: rootDir,
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
  });
  electronProc.on('exit', () => {
    vite.kill();
    process.exit(0);
  });
} catch (err) {
  vite.kill();
  console.error(err);
  process.exit(1);
}
