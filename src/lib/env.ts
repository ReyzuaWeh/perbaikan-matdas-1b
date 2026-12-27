import fs from 'node:fs';
import path from 'node:path';

function parseDotEnvText(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const DOT_ENV_PATH = path.resolve(process.cwd(), '.env');
let dotEnvMtimeMs = -1;
let currentDotEnv: Record<string, string> = {};

function refreshDotEnvCache(): void {
  if (process.env.VERCEL) return;
  try {
    if (!fs.existsSync(DOT_ENV_PATH)) {
      dotEnvMtimeMs = 0;
      currentDotEnv = {};
      return;
    }
    const stat = fs.statSync(DOT_ENV_PATH);
    if (stat.mtimeMs !== dotEnvMtimeMs) {
      dotEnvMtimeMs = stat.mtimeMs;
      currentDotEnv = parseDotEnvText(fs.readFileSync(DOT_ENV_PATH, 'utf8'));
    }
  } catch {
    // Ignore read errors and fall back to process.env.
  }
}

refreshDotEnvCache();
const initialDotEnv: Record<string, string> = { ...currentDotEnv };

export function getEnvVersion(): number {
  refreshDotEnvCache();
  return dotEnvMtimeMs;
}

export function readEnv(key: string): string {
  refreshDotEnvCache();
  const procVal = process.env[key];
  if (procVal !== undefined && procVal !== initialDotEnv[key]) {
    return procVal.trim();
  }
  if (key in currentDotEnv) {
    return currentDotEnv[key].trim();
  }
  const metaVal = (import.meta.env as Record<string, string | undefined> | undefined)?.[key];
  return (procVal ?? metaVal ?? '').trim();
}
