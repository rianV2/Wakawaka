// test/helpers.mjs — shared test utilities (no dependencies)
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

// Boot server.mjs on a throwaway port; resolve once it answers.
export async function startServer(port = 8899) {
  const proc = spawn('node', ['server.mjs'], {
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  const url = `http://localhost:${port}`;
  const attempts = 50;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url + '/');
      if (res.ok) return { url, close: () => proc.kill() };
    } catch { /* not up yet */ }
    await sleep(100);
  }
  proc.kill();
  throw new Error(`server failed to start on port ${port} after ${attempts} attempts`);
}

export async function fetchText(url, init) {
  const res = await fetch(url, init);
  return { status: res.status, text: await res.text() };
}
