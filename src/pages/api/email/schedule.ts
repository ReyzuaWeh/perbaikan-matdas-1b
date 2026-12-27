import type { APIRoute } from 'astro';
import { isAuthenticatedAdminRequest } from '../../../lib/admin-auth';
import {
  ensureEmailSchedulerStarted,
  getGmailConfigStatus,
  getJakartaNowParts,
  getLiveEmailConfig,
  verifyEmailAdminSecret,
} from '../../../lib/email';

export const GET: APIRoute = async ({ request }) => {
  try {
    ensureEmailSchedulerStarted();
    const adminSession = await isAuthenticatedAdminRequest(request);
    if (!adminSession.authenticated && !verifyEmailAdminSecret(request)) {
      return new Response(
        JSON.stringify({ error: 'Akses ditolak. Login admin atau sertakan token admin email.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const config = await getLiveEmailConfig();
    const gmail = await getGmailConfigStatus();
    return new Response(
      JSON.stringify({
        config,
        gmail,
        serverTimeWib: getJakartaNowParts(),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('GET /api/email/schedule failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal memuat konfigurasi jadwal email.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
