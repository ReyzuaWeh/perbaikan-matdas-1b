import type { APIRoute } from 'astro';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  isAdminPasswordConfigured,
  issueAdminSessionCookie,
  recordLoginFailure,
  verifyAdminPassword,
  verifySameOrigin,
} from '../../../lib/admin-auth';

export const POST: APIRoute = async ({ request, url }) => {
  if (!verifySameOrigin(request, url)) {
    return new Response(
      JSON.stringify({ error: 'Permintaan lintas origin ditolak.' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (!isAdminPasswordConfigured()) {
    return new Response(
      JSON.stringify({
        error:
          'ADMIN_PASSWORD belum diatur di file .env (minimal 8 karakter).',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const ip = getClientIp(request);
  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    return new Response(
      JSON.stringify({
        error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(rate.retryAfterSec / 60)} menit.`,
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(rate.retryAfterSec),
        },
      }
    );
  }

  let password = '';
  try {
    const body = await request.json();
    password = typeof body?.password === 'string' ? body.password : '';
  } catch {
    return new Response(
      JSON.stringify({ error: 'Format permintaan tidak valid.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (!verifyAdminPassword(password)) {
    recordLoginFailure(ip);
    return new Response(
      JSON.stringify({ error: 'Password admin salah.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  clearLoginFailures(ip);
  const setCookie = await issueAdminSessionCookie(request, url);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': setCookie,
      'Cache-Control': 'no-store',
    },
  });
};
