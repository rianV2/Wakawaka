// Minimal .env reader (no dependency). Values are trimmed; quotes optional.
import { readFileSync } from 'node:fs';

export function loadEnv(path) {
  const env = {};
  try {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/i);
      if (m) env[m[1]] = m[2].trim();
    }
  } catch { /* a missing .env is handled by whoever needs a given key */ }
  return env;
}
