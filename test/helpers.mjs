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
  for (let i = 0; i < 50; i++) {
    try { await fetch(url + '/'); break; } catch { await sleep(100); }
  }
  return { url, close: () => proc.kill() };
}

export async function fetchText(url, init) {
  const res = await fetch(url, init);
  return { status: res.status, text: await res.text() };
}
