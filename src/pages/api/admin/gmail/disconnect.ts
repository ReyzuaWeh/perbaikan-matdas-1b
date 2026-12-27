import type { APIRoute } from 'astro';
import { requireAdminApi } from '../../../../lib/admin-auth';
import { disconnectStoredGmail, getGmailConfigStatus } from '../../../../lib/email';

export const POST: APIRoute = async ({ request, url }) => {
  const auth = await requireAdminApi(request, url, true);
  if (!auth.ok) return auth.response;

  try {
    await disconnectStoredGmail();
    const gmail = await getGmailConfigStatus();
    return new Response(JSON.stringify({ ok: true, gmail }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('POST /api/admin/gmail/disconnect failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal memutus koneksi Gmail OAuth2.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
