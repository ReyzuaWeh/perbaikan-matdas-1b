import type { APIRoute } from 'astro';
import {
  revokeAdminSessionFromRequest,
  verifySameOrigin,
} from '../../../lib/admin-auth';

export const POST: APIRoute = async ({ request, url }) => {
  if (!verifySameOrigin(request, url)) {
    return new Response(
      JSON.stringify({ error: 'Permintaan lintas origin ditolak.' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const clearCookie = await revokeAdminSessionFromRequest(request, url);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': clearCookie,
      'Cache-Control': 'no-store',
    },
  });
};
