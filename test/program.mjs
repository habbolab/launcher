// Starts the shell where nobody sees it. On Linux that takes xvfb: a window that is not shown is slowed down there.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = process.env.CARGO_TARGET_DIR ?? join(root, 'shell', 'target');
const file = join(target, 'debug', process.platform === 'win32' ? 'openclient.exe' : 'openclient');

export function start(env) {
  if (!existsSync(file)) throw new Error('build the shell first: npm run test:shell');
  const hidden = process.platform === 'linux' ? {} : { LAUNCHER_HIDDEN: '1' };
  const program = spawn(file, { env: { ...process.env, ...hidden, ...env }, stdio: 'inherit' });
  return {
    stop: async () => {
      if (program.exitCode !== null || program.signalCode !== null) return;
      program.kill('SIGKILL');
      await once(program, 'exit');
    },
  };
}

export async function serve(t, answer) {
  const server = createServer(answer);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => (server.closeAllConnections(), server.close()));
  return `http://127.0.0.1:${server.address().port}`;
}

export const within = (seconds, promise, what) =>
  Promise.race([
    promise,
    new Promise((_, failed) => setTimeout(failed, seconds * 1000, new Error(`${what} took too long`)).unref()),
  ]);
