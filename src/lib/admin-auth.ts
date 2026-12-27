import crypto from 'node:crypto';
import { readEnv } from './env';
import {
  createAdminSessionRecord,
  deleteAdminSessionHash,
  isValidAdminSessionHash,
} from './db';

export const ADMIN_SESSION_COOKIE = 'pendataan_admin_session';
export const GMAIL_OAUTH_STATE_COOKIE = 'pendataan_gmail_oauth_state';
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MAX_LOGIN_FAILURES = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

interface FailureBucket {
  timestamps: number[];
}

const failureMap = new Map<string, FailureBucket>();

export function isAdminPasswordConfigured(): boolean {
  return readEnv('ADMIN_PASSWORD').length >= 8;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const bufB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminPassword(candidate: string): boolean {
  const expected = readEnv('ADMIN_PASSWORD');
  if (expected.length < 8 || !candidate) return false;
  return timingSafeEqualStr(candidate, expected);
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'local';
}

export function checkLoginRateLimit(
  ip: string,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const bucket = failureMap.get(ip);
  if (!bucket) return { allowed: true, retryAfterSec: 0 };

  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
  if (bucket.timestamps.length < MAX_LOGIN_FAILURES) {
    if (bucket.timestamps.length === 0) failureMap.delete(ip);
    return { allowed: true, retryAfterSec: 0 };
  }

  const oldest = bucket.timestamps[0];
  const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - nowMs) / 1000));
  return { allowed: false, retryAfterSec };
}

export function recordLoginFailure(ip: string, nowMs = Date.now()): void {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const bucket = failureMap.get(ip) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
  bucket.timestamps.push(nowMs);
  failureMap.set(ip, bucket);
}

export function clearLoginFailures(ip: string): void {
  failureMap.delete(ip);
}

export function resolveRequestOrigin(request: Request, url: URL): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto = forwardedProto || url.protocol.replace(':', '') || 'http';
  if (forwardedHost) {
    return `${proto}://${forwardedHost}`;
  }
  const hostHeader = request.headers.get('host')?.trim();
  if (hostHeader) {
    return `${proto}://${hostHeader}`;
  }
  return url.origin;
}

export function verifySameOrigin(request: Request, url: URL): boolean {
  const allowed = new Set<string>([url.origin, resolveRequestOrigin(request, url)]);
  const originHeader = request.headers.get('origin')?.trim();
  if (originHeader) {
    return allowed.has(originHeader);
  }
  const refererHeader = request.headers.get('referer')?.trim();
  if (refererHeader) {
    try {
      return allowed.has(new URL(refererHeader).origin);
    } catch {
      return false;
    }
  }
  return false;
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function serializeCookie(
  name: string,
  value: string,
  options: { maxAge: number; secure: boolean }
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${options.maxAge}`,
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export async function isAuthenticatedAdminRequest(
  request: Request
): Promise<{ authenticated: boolean; tokenHash: string | null }> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies[ADMIN_SESSION_COOKIE];
  if (!token || token.length < 20) {
    return { authenticated: false, tokenHash: null };
  }
  const tokenHash = sha256Hex(token);
  const valid = await isValidAdminSessionHash(tokenHash);
  return { authenticated: valid, tokenHash: valid ? tokenHash : null };
}

export async function issueAdminSessionCookie(
  request: Request,
  url: URL
): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(token);
  await createAdminSessionRecord(tokenHash, Date.now() + SESSION_TTL_SECONDS * 1000);
  const isHttps = resolveRequestOrigin(request, url).startsWith('https://');
  return serializeCookie(ADMIN_SESSION_COOKIE, token, {
    maxAge: SESSION_TTL_SECONDS,
    secure: isHttps,
  });
}

export async function revokeAdminSessionFromRequest(
  request: Request,
  url: URL
): Promise<string> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies[ADMIN_SESSION_COOKIE];
  if (token) {
    await deleteAdminSessionHash(sha256Hex(token));
  }
  const isHttps = resolveRequestOrigin(request, url).startsWith('https://');
  return serializeCookie(ADMIN_SESSION_COOKIE, '', {
    maxAge: 0,
    secure: isHttps,
  });
}

export async function requireAdminApi(
  request: Request,
  url: URL,
  mutating: boolean
): Promise<{ ok: true; tokenHash: string } | { ok: false; response: Response }> {
  if (mutating && !verifySameOrigin(request, url)) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Permintaan lintas origin ditolak.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      ),
    };
  }

  const session = await isAuthenticatedAdminRequest(request);
  if (!session.authenticated || !session.tokenHash) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({
          error: 'Sesi admin tidak valid atau sudah berakhir. Silakan login kembali.',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      ),
    };
  }

  return { ok: true, tokenHash: session.tokenHash };
}
