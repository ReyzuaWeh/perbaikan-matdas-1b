import type { APIRoute } from 'astro';
import {
  isAuthenticatedAdminRequest,
  verifySameOrigin,
} from '../../../lib/admin-auth';
import {
  ensureEmailSchedulerStarted,
  getGmailConfigStatus,
  getJakartaNowParts,
  parseRecipientEmails,
  runScheduledEmailTick,
  sendRekapEmail,
  verifyEmailAdminSecret,
} from '../../../lib/email';

ensureEmailSchedulerStarted();

export const POST: APIRoute = async ({ request, url }) => {
  try {
    ensureEmailSchedulerStarted();
    const hasSecret = verifyEmailAdminSecret(request);
    const adminSession = hasSecret
      ? { authenticated: false, tokenHash: null }
      : await isAuthenticatedAdminRequest(request);

    if (!hasSecret && !adminSession.authenticated) {
      return new Response(
        JSON.stringify({ error: 'Akses ditolak. Login admin atau sertakan token admin email.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (adminSession.authenticated && !hasSecret && !verifySameOrigin(request, url)) {
      return new Response(
        JSON.stringify({ error: 'Permintaan lintas origin ditolak.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const mode = url.searchParams.get('mode') || 'manual';

    if (mode === 'scheduled') {
      const tick = await runScheduledEmailTick();
      return new Response(
        JSON.stringify({
          ...tick,
          serverTimeWib: getJakartaNowParts(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const gmail = await getGmailConfigStatus();
    if (!gmail.configured) {
      return new Response(
        JSON.stringify({
          error:
            'Gmail OAuth2 belum terhubung. Isi GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET di .env lalu hubungkan akun Gmail melalui halaman /admin.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    let recipientOverride: string | undefined;
    try {
      const body = await request.json();
      if (typeof body?.recipientEmail === 'string' && body.recipientEmail.trim()) {
        const candidate = body.recipientEmail.trim();
        if (parseRecipientEmails(candidate).length === 0) {
          return new Response(
            JSON.stringify({ error: 'Format alamat email tujuan tidak valid.' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        recipientOverride = candidate;
      }
    } catch {
      // Empty request body falls back to EMAIL_TO from .env.
    }

    const result = await sendRekapEmail({ recipientEmail: recipientOverride });
    return new Response(
      JSON.stringify({
        sent: true,
        ...result,
        serverTimeWib: getJakartaNowParts(),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Gagal mengirim email rekap.';
    console.error('POST /api/email/send failed:', error);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
