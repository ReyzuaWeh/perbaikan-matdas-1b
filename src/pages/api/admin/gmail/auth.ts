import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import {
  GMAIL_OAUTH_STATE_COOKIE,
  isAuthenticatedAdminRequest,
  resolveRequestOrigin,
  serializeCookie,
} from '../../../../lib/admin-auth';
import {
  buildGoogleOAuthUrl,
  resolveGmailRedirectUri,
} from '../../../../lib/email';

export const GET: APIRoute = async ({ request, url }) => {
  const session = await isAuthenticatedAdminRequest(request);
  if (!session.authenticated) {
    return new Response(null, {
      status: 302,
      headers: { Location: '/admin?gmail_error=unauthorized' },
    });
  }

  const redirectUri = resolveGmailRedirectUri(request, url);
  const state = crypto.randomBytes(24).toString('base64url');
  const isHttps = resolveRequestOrigin(request, url).startsWith('https://');

  try {
    const authUrl = buildGoogleOAuthUrl(redirectUri, state);
    const stateCookie = serializeCookie(GMAIL_OAUTH_STATE_COOKIE, state, {
      maxAge: 600,
      secure: isHttps,
    });

    return new Response(null, {
      status: 302,
      headers: {
        Location: authUrl,
        'Set-Cookie': stateCookie,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(null, {
      status: 302,
      headers: { Location: '/admin?gmail_error=missing_client_credentials' },
    });
  }
};
