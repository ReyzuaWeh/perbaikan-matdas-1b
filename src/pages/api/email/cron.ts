import type { APIRoute } from 'astro';
import {
  getJakartaNowParts,
  runScheduledEmailTick,
  verifyEmailAdminSecret,
} from '../../../lib/email';

export const GET: APIRoute = async ({ request }) => {
  if (!verifyEmailAdminSecret(request)) {
    return new Response(
      JSON.stringify({ error: 'Akses cron ditolak. Atur CRON_SECRET atau EMAIL_ADMIN_SECRET.' }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      }
    );
  }

  try {
    const tick = await runScheduledEmailTick(new Date(), 60);
    return new Response(
      JSON.stringify({
        ...tick,
        serverTimeWib: getJakartaNowParts(),
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Gagal menjalankan cron email rekap.';
    console.error('GET /api/email/cron failed:', error);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
};
