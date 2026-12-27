import type { APIRoute } from 'astro';
import {
  GMAIL_OAUTH_STATE_COOKIE,
  isAuthenticatedAdminRequest,
  parseCookies,
  resolveRequestOrigin,
  serializeCookie,
  timingSafeEqualStr,
} from '../../../../lib/admin-auth';
import {
  completeGoogleOAuthCallback,
  resolveGmailRedirectUri,
} from '../../../../lib/email';

export const GET: APIRoute = async ({ request, url }) => {
  const isHttps = resolveRequestOrigin(request, url).startsWith('https://');
  const clearStateCookie = serializeCookie(GMAIL_OAUTH_STATE_COOKIE, '', {
    maxAge: 0,
    secure: isHttps,
  });

  const redirectWithError = (code: string) =>
    new Response(null, {
      status: 302,
      headers: {
        Location: `/admin?gmail_error=${encodeURIComponent(code)}`,
        'Set-Cookie': clearStateCookie,
        'Cache-Control': 'no-store',
      },
    });

  const session = await isAuthenticatedAdminRequest(request);
  if (!session.authenticated) {
    return redirectWithError('unauthorized');
  }

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    return redirectWithError(oauthError);
  }

  const code = (url.searchParams.get('code') || '').trim();
  const stateParam = (url.searchParams.get('state') || '').trim();
  const cookies = parseCookies(request.headers.get('cookie'));
  const expectedState = (cookies[GMAIL_OAUTH_STATE_COOKIE] || '').trim();

  if (!code || !stateParam || !expectedState || !timingSafeEqualStr(stateParam, expectedState)) {
    return redirectWithError('invalid_state');
  }

  try {
    const redirectUri = resolveGmailRedirectUri(request, url);
    await completeGoogleOAuthCallback(code, redirectUri);
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/admin?gmail=connected',
        'Set-Cookie': clearStateCookie,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'oauth_exchange_failed';
    console.error('GET /api/admin/gmail/callback failed:', msg);
    return redirectWithError(msg.slice(0, 120));
  }
};
