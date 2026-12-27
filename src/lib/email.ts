import nodemailer from 'nodemailer';
import { readEnv, getEnvVersion } from './env';
import { resolveRequestOrigin, timingSafeEqualStr } from './admin-auth';
import { EXAM_SCHEDULE, type RegistrationSummaryItem } from './rules';
import {
  clearStoredGmailOAuth,
  getEmailDeliveryState,
  getStoredGmailOAuth,
  listRegistrations,
  recordEmailSendResult,
  saveStoredGmailOAuth,
  type EmailDeliveryState,
} from './db';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SINGLE_EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

export interface JakartaNowParts {
  dateStr: string;
  timeStr: string;
  displayWib: string;
}

export interface GmailConfigStatus {
  configured: boolean;
  hasClientCredentials: boolean;
  senderEmail: string | null;
  senderName: string;
  source: 'app_password' | 'oauth_db' | 'oauth_env' | 'none';
  requiresSecret: boolean;
}

export function normalizeAppPassword(raw: string): string {
  return raw.replace(/\s+/g, '');
}

export interface LiveEmailConfig extends EmailDeliveryState {
  enabled: boolean;
  sendTime: string;
  timezone: string;
  recipientEmail: string;
}

export function isValidTimeHHMM(value: string): boolean {
  return TIME_RE.test(value.trim());
}

function toMinutes(hhmm: string): number | null {
  const match = TIME_RE.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinScheduleWindow(
  nowTimeStr: string,
  targetTimeStr: string,
  windowMinutes = 5
): boolean {
  const nowMin = toMinutes(nowTimeStr);
  const targetMin = toMinutes(targetTimeStr);
  if (nowMin === null || targetMin === null) return false;
  return nowMin >= targetMin && nowMin < targetMin + windowMinutes;
}

export function parseRecipientEmails(raw: string): string[] {
  if (/[\r\n]/.test(raw)) return [];
  const items = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0) return [];
  return items.every((email) => SINGLE_EMAIL_RE.test(email)) ? items : [];
}

export function getJakartaNowParts(date = new Date()): JakartaNowParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const hour = pick('hour');
  const minute = pick('minute');

  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${hour}:${minute}`,
    displayWib: `${day}/${month}/${year} ${hour}:${minute} WIB`,
  };
}

interface ResolvedOAuth {
  clientId: string;
  clientSecret: string;
  senderEmail: string | null;
  refreshToken: string | null;
  source: 'oauth_db' | 'oauth_env' | 'none';
}

async function resolveGmailOAuth(): Promise<ResolvedOAuth> {
  const clientId = readEnv('GMAIL_CLIENT_ID');
  const clientSecret = readEnv('GMAIL_CLIENT_SECRET');

  const stored = await getStoredGmailOAuth();
  if (stored) {
    return {
      clientId,
      clientSecret,
      senderEmail: stored.email,
      refreshToken: stored.refreshToken,
      source: 'oauth_db',
    };
  }

  const envRefresh = readEnv('GMAIL_REFRESH_TOKEN');
  const envUser = readEnv('GMAIL_USER');
  if (envRefresh && envUser) {
    return {
      clientId,
      clientSecret,
      senderEmail: envUser,
      refreshToken: envRefresh,
      source: 'oauth_env',
    };
  }

  return {
    clientId,
    clientSecret,
    senderEmail: envUser || null,
    refreshToken: null,
    source: 'none',
  };
}

export async function getGmailConfigStatus(): Promise<GmailConfigStatus> {
  const senderName = readEnv('GMAIL_SENDER_NAME') || 'Pendataan Ujian Semester 1';
  const requiresSecret = (readEnv('EMAIL_ADMIN_SECRET') || readEnv('CRON_SECRET')).length > 0;
  const envUser = readEnv('GMAIL_USER');
  const appPass = normalizeAppPassword(readEnv('GMAIL_APP_PASSWORD'));
  const hasClientCredentials =
    readEnv('GMAIL_CLIENT_ID').length > 0 && readEnv('GMAIL_CLIENT_SECRET').length > 0;

  if (envUser && appPass) {
    return {
      configured: true,
      hasClientCredentials,
      senderEmail: envUser,
      senderName,
      source: 'app_password',
      requiresSecret,
    };
  }

  const oauth = await resolveGmailOAuth();
  return {
    configured:
      hasClientCredentials && Boolean(oauth.refreshToken) && Boolean(oauth.senderEmail),
    hasClientCredentials,
    senderEmail: oauth.senderEmail,
    senderName,
    source: oauth.source,
    requiresSecret,
  };
}

export function resolveGmailRedirectUri(request: Request, url: URL): string {
  const explicit = readEnv('GMAIL_REDIRECT_URI');
  if (explicit) return explicit;
  return `${resolveRequestOrigin(request, url)}/api/admin/gmail/callback`;
}

export function buildGoogleOAuthUrl(redirectUri: string, state: string): string {
  const clientId = readEnv('GMAIL_CLIENT_ID');
  const clientSecret = readEnv('GMAIL_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error(
      'GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET belum diisi di file .env.'
    );
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_OAUTH_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function completeGoogleOAuthCallback(
  code: string,
  redirectUri: string
): Promise<{ email: string }> {
  const clientId = readEnv('GMAIL_CLIENT_ID');
  const clientSecret = readEnv('GMAIL_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error('GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET belum diisi di .env.');
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description ||
        tokenData.error ||
        'Gagal menukar kode OAuth2 Google.'
    );
  }

  let email = readEnv('GMAIL_USER');
  const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (userRes.ok) {
    const userJson = (await userRes.json().catch(() => ({}))) as { email?: string };
    if (userJson.email) {
      email = userJson.email.trim();
    }
  }

  if (!email) {
    throw new Error(
      'Gagal membaca alamat Gmail dari Google. Isi GMAIL_USER di .env atau ulangi koneksi.'
    );
  }

  let refreshToken = tokenData.refresh_token?.trim() || '';
  if (!refreshToken) {
    const existing = await getStoredGmailOAuth();
    if (existing && existing.email.toLowerCase() === email.toLowerCase()) {
      refreshToken = existing.refreshToken;
    }
  }

  if (!refreshToken) {
    throw new Error(
      'Google tidak mengirimkan refresh_token. Cabut akses aplikasi di myaccount.google.com/permissions lalu hubungkan ulang.'
    );
  }

  await saveStoredGmailOAuth(email, refreshToken);
  return { email };
}

export async function disconnectStoredGmail(): Promise<void> {
  await clearStoredGmailOAuth();
}

export async function getLiveEmailConfig(): Promise<LiveEmailConfig> {
  const rawTime = readEnv('EMAIL_SEND_TIME') || '18:00';
  const sendTime = isValidTimeHHMM(rawTime) ? rawTime : '18:00';
  const enabled = readEnv('EMAIL_SCHEDULE_ENABLED').toLowerCase() === 'true';
  const recipientEmail = readEnv('EMAIL_TO');
  const delivery = await getEmailDeliveryState();

  return {
    enabled,
    sendTime,
    timezone: 'Asia/Jakarta',
    recipientEmail,
    ...delivery,
  };
}

export function verifyEmailAdminSecret(request: Request): boolean {
  const secrets = [readEnv('EMAIL_ADMIN_SECRET'), readEnv('CRON_SECRET')].filter(
    (s) => s.length > 0
  );
  if (secrets.length === 0) return false;
  const headerToken = request.headers.get('x-email-secret')?.trim() ?? '';
  const authHeader = request.headers.get('authorization')?.trim() ?? '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  return secrets.some(
    (expected) =>
      (headerToken.length > 0 && timingSafeEqualStr(headerToken, expected)) ||
      (bearerToken.length > 0 && timingSafeEqualStr(bearerToken, expected))
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function summarizeNotes(item: RegistrationSummaryItem): string {
  const parts: string[] = [];
  if (item.pdfFiles.length > 0) {
    parts.push(`PDF: ${item.pdfFiles.map((f) => f.taskKey).join(', ')}`);
  }
  const gradedEntries = Object.values(item.adminGrades || {});
  if (gradedEntries.length > 0) {
    parts.push(
      `Nilai Tugas Admin: ${gradedEntries
        .map((g) => `${g.taskKey}=${g.score}`)
        .join(', ')}`
    );
  }
  for (const [key, val] of Object.entries(item.missingScoresObject || {})) {
    if (val.susulan) {
      parts.push(`${key}: Susulan`);
    } else if (val.score !== null && val.score !== undefined) {
      parts.push(`${key}: ${val.score}`);
    }
  }
  return parts.join('; ');
}

export function formatRekapEmail(
  registrations: RegistrationSummaryItem[],
  sentAtWib: string
): { subject: string; text: string; html: string } {
  const perbaikan = registrations.filter((r) => r.kategori === 'perbaikan');
  const remedial = registrations.filter((r) => r.kategori === 'remedial');

  const subject = `Rekap Peserta Ujian Perbaikan Nilai & Remedial (${EXAM_SCHEDULE.hariTanggal})`;

  const formatTextList = (title: string, items: RegistrationSummaryItem[]) => {
    if (items.length === 0) {
      return `${title} (0 orang):\n1. Belum ada peserta terdaftar.`;
    }
    const lines = items.map((item, idx) => {
      const notes = summarizeNotes(item);
      const suffix = notes ? ` | ${notes}` : '';
      return `${idx + 1}. ${item.nama} (${item.nim}) | Nilai Awal: ${item.hurufMutu} (${item.nilaiAkhir.toFixed(2)})${suffix}`;
    });
    return `${title} (${items.length} orang):\n${lines.join('\n')}`;
  };

  const text = [
    'Rekap Peserta Ujian Perbaikan Nilai & Remedial',
    `Jadwal Ujian: ${EXAM_SCHEDULE.hariTanggal}, ${EXAM_SCHEDULE.waktu}`,
    `Total Terdaftar: ${registrations.length} orang (Perbaikan: ${perbaikan.length}, Remedial: ${remedial.length})`,
    '',
    formatTextList('Peserta Ujian Perbaikan Nilai', perbaikan),
    '',
    formatTextList('Peserta Ujian Remedial', remedial),
    '',
    `Dikirim otomatis melalui sistem pendataan pada ${sentAtWib}.`,
  ].join('\n');

  const renderHtmlTable = (title: string, items: RegistrationSummaryItem[]) => {
    if (items.length === 0) {
      return `<h2 style="font-size:15px;margin:20px 0 8px;color:#0a0a0a;">${escapeHtml(title)} (0)</h2>
<p style="font-size:13px;color:#525252;margin:0 0 12px;">Belum ada peserta terdaftar.</p>`;
    }

    const rows = items
      .map((item, idx) => {
        const notes = summarizeNotes(item) || '-';
        return `<tr>
  <td style="padding:8px;border:1px solid #d4d4d4;font-family:monospace;">${idx + 1}</td>
  <td style="padding:8px;border:1px solid #d4d4d4;font-weight:600;">${escapeHtml(item.nama)}</td>
  <td style="padding:8px;border:1px solid #d4d4d4;font-family:monospace;">${escapeHtml(item.nim)}</td>
  <td style="padding:8px;border:1px solid #d4d4d4;font-family:monospace;">${escapeHtml(item.hurufMutu)} (${item.nilaiAkhir.toFixed(2)})</td>
  <td style="padding:8px;border:1px solid #d4d4d4;color:#404040;">${escapeHtml(notes)}</td>
</tr>`;
      })
      .join('\n');

    return `<h2 style="font-size:15px;margin:20px 0 8px;color:#0a0a0a;">${escapeHtml(title)} (${items.length})</h2>
<table style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:12px;">
  <thead>
    <tr style="background:#f5f5f5;text-align:left;">
      <th style="padding:8px;border:1px solid #d4d4d4;width:36px;">No</th>
      <th style="padding:8px;border:1px solid #d4d4d4;">Nama</th>
      <th style="padding:8px;border:1px solid #d4d4d4;">NIM</th>
      <th style="padding:8px;border:1px solid #d4d4d4;">Nilai Awal</th>
      <th style="padding:8px;border:1px solid #d4d4d4;">Kelengkapan</th>
    </tr>
  </thead>
  <tbody>
    ${rows}
  </tbody>
</table>`;
  };

  const html = `<!doctype html>
<html lang="id">
<body style="font-family:Arial,Helvetica,sans-serif;color:#0a0a0a;line-height:1.5;max-width:680px;margin:0 auto;padding:16px;">
  <h1 style="font-size:18px;margin:0 0 6px;">Rekap Peserta Ujian Perbaikan Nilai &amp; Remedial</h1>
  <p style="font-size:13px;color:#525252;margin:0 0 16px;">
    Jadwal: ${escapeHtml(EXAM_SCHEDULE.hariTanggal)}, ${escapeHtml(EXAM_SCHEDULE.waktu)}<br />
    Total terdaftar: <strong>${registrations.length}</strong> (Perbaikan Nilai: ${perbaikan.length}, Remedial: ${remedial.length})
  </p>
  ${renderHtmlTable('Peserta Ujian Perbaikan Nilai', perbaikan)}
  ${renderHtmlTable('Peserta Ujian Remedial', remedial)}
  <p style="font-size:12px;color:#525252;margin-top:20px;border-top:1px solid #e5e5e5;padding-top:10px;">
    Dikirim pada ${escapeHtml(sentAtWib)} melalui sistem Pendataan Ujian Semester 1.
  </p>
</body>
</html>`;

  return { subject, text, html };
}

export interface SendRekapEmailResult {
  messageId: string;
  recipient: string;
  counts: { perbaikan: number; remedial: number; total: number };
  config: LiveEmailConfig;
}

async function mintGmailAccessToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    if (data.error === 'invalid_grant') {
      throw new Error(
        'Token Google OAuth2 tidak valid atau kedaluwarsa. Buka halaman /admin lalu klik Hubungkan Ulang Gmail.'
      );
    }
    throw new Error(
      data.error_description ||
        data.error ||
        'Gagal mendapatkan access_token Google OAuth2.'
    );
  }

  return data.access_token;
}

export async function sendRekapEmail(options: {
  recipientEmail?: string;
  sentKey?: string;
}): Promise<SendRekapEmailResult> {
  const senderName = readEnv('GMAIL_SENDER_NAME') || 'Pendataan Ujian Semester 1';
  const envUser = readEnv('GMAIL_USER');
  const appPass = normalizeAppPassword(readEnv('GMAIL_APP_PASSWORD'));
  const useAppPassword = Boolean(envUser && appPass);

  const oauth = useAppPassword ? null : await resolveGmailOAuth();
  if (!useAppPassword) {
    if (!oauth?.clientId || !oauth.clientSecret) {
      throw new Error(
        'Isi GMAIL_USER dan GMAIL_APP_PASSWORD (atau GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET) di file .env.'
      );
    }
    if (!oauth.refreshToken || !oauth.senderEmail) {
      throw new Error(
        'Akun Gmail belum dihubungkan (OAuth2). Login ke /admin lalu klik Hubungkan Gmail (OAuth2).'
      );
    }
  }

  const currentConfig = await getLiveEmailConfig();
  const targetRaw = (options.recipientEmail ?? currentConfig.recipientEmail).trim();
  const recipients = parseRecipientEmails(targetRaw);
  if (recipients.length === 0) {
    throw new Error('Alamat email tujuan belum diisi atau format email tidak valid.');
  }

  const registrations = await listRegistrations();
  const nowParts = getJakartaNowParts();
  const payload = formatRekapEmail(registrations, nowParts.displayWib);

  try {
    let messageId = '';

    if (useAppPassword) {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: envUser, pass: appPass },
      });

      const info = await transporter.sendMail({
        from: `"${senderName.replace(/"/g, '')}" <${envUser}>`,
        replyTo: envUser,
        to: recipients.join(', '),
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      });
      messageId = info.messageId;
    } else if (oauth && oauth.refreshToken && oauth.senderEmail) {
      const accessToken = await mintGmailAccessToken(
        oauth.clientId,
        oauth.clientSecret,
        oauth.refreshToken
      );

      const mimeBuilder = nodemailer.createTransport({
        streamTransport: true,
        buffer: true,
        newline: 'unix',
      });

      const compiled = await mimeBuilder.sendMail({
        from: `"${senderName.replace(/"/g, '')}" <${oauth.senderEmail}>`,
        replyTo: oauth.senderEmail,
        to: recipients.join(', '),
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      });

      const rawMime = (compiled.message as Buffer).toString('base64url');

      const sendRes = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw: rawMime }),
        }
      );

      const sendJson = (await sendRes.json().catch(() => ({}))) as {
        id?: string;
        error?: { message?: string; status?: string };
      };

      if (!sendRes.ok || !sendJson.id) {
        const apiMsg = sendJson.error?.message || `HTTP ${sendRes.status}`;
        if (/Gmail API has not been used|accessNotConfigured/i.test(apiMsg)) {
          throw new Error(
            'Gmail API belum diaktifkan di Google Cloud Console. Buka APIs & Services > Library > Gmail API > Enable.'
          );
        }
        throw new Error(`Gagal mengirim via Gmail API: ${apiMsg}`);
      }
      messageId = sendJson.id;
    }

    const delivery = await recordEmailSendResult({
      enabled: currentConfig.enabled,
      sendTime: currentConfig.sendTime,
      recipientEmail: currentConfig.recipientEmail,
      status: 'sent',
      sentKey: options.sentKey,
      error: null,
    });

    const perbaikanCount = registrations.filter((r) => r.kategori === 'perbaikan').length;
    const remedialCount = registrations.filter((r) => r.kategori === 'remedial').length;

    return {
      messageId,
      recipient: recipients.join(', '),
      counts: {
        perbaikan: perbaikanCount,
        remedial: remedialCount,
        total: registrations.length,
      },
      config: {
        ...currentConfig,
        ...delivery,
      },
    };
  } catch (err) {
    const rawMessage =
      err instanceof Error ? err.message : 'Gagal mengirim email melalui Gmail.';
    const message = /534|Application-specific password|InvalidSecondFactor/i.test(rawMessage)
      ? 'Login Gmail ditolak (534): pastikan GMAIL_APP_PASSWORD berisi 16 karakter App Password Google yang sesuai dengan GMAIL_USER.'
      : rawMessage;
    await recordEmailSendResult({
      enabled: currentConfig.enabled,
      sendTime: currentConfig.sendTime,
      recipientEmail: currentConfig.recipientEmail,
      status: 'error',
      error: message,
    });
    throw new Error(message);
  }
}

interface SchedulerState {
  runningTick: boolean;
  timer?: ReturnType<typeof setInterval>;
  lastFailedAttemptKey: string | null;
  lastLoggedConfigSig: string | null;
}

const globalForScheduler = globalThis as typeof globalThis & {
  __pendataanEmailScheduler?: SchedulerState;
};

function getSchedulerState(): SchedulerState {
  if (!globalForScheduler.__pendataanEmailScheduler) {
    globalForScheduler.__pendataanEmailScheduler = {
      runningTick: false,
      lastFailedAttemptKey: null,
      lastLoggedConfigSig: null,
    };
  }
  return globalForScheduler.__pendataanEmailScheduler;
}

function logSchedulerStatusIfChanged(
  config: LiveEmailConfig,
  gmail: GmailConfigStatus
): void {
  const state = getSchedulerState();
  const sig = `${config.enabled}|${config.sendTime}|${config.recipientEmail}|${gmail.configured}|${gmail.senderEmail ?? ''}|${gmail.source}`;
  if (state.lastLoggedConfigSig === sig) return;
  state.lastLoggedConfigSig = sig;

  if (!gmail.configured) {
    console.warn(
      '[email-scheduler] Gmail belum terkonfigurasi. Isi GMAIL_USER dan GMAIL_APP_PASSWORD di .env (atau hubungkan OAuth2 lewat /admin).'
    );
  }

  if (config.enabled) {
    console.log(
      `[email-scheduler] Status: aktif, jadwal kirim ${config.sendTime} WIB ke ${config.recipientEmail || '(tujuan kosong)'}`
    );
  } else {
    console.log('[email-scheduler] Status: nonaktif');
  }
}

export async function runScheduledEmailTick(
  now = new Date(),
  windowMinutes = 5
): Promise<{
  triggered: boolean;
  reason: string;
}> {
  const gmail = await getGmailConfigStatus();
  const config = await getLiveEmailConfig();
  logSchedulerStatusIfChanged(config, gmail);

  if (!gmail.configured) {
    return { triggered: false, reason: 'gmail_not_configured' };
  }

  if (!config.enabled) {
    return { triggered: false, reason: 'schedule_disabled' };
  }

  if (parseRecipientEmails(config.recipientEmail).length === 0) {
    return { triggered: false, reason: 'recipient_missing' };
  }

  const parts = getJakartaNowParts(now);
  const slotKey = `${parts.dateStr} ${config.sendTime}`;

  if (!isWithinScheduleWindow(parts.timeStr, config.sendTime, windowMinutes)) {
    return { triggered: false, reason: 'not_scheduled_time' };
  }

  if (config.lastSentKey === slotKey) {
    return { triggered: false, reason: 'already_sent_for_slot' };
  }

  const state = getSchedulerState();
  const attemptKey = `${slotKey}|${getEnvVersion()}|${gmail.source}`;
  if (state.lastFailedAttemptKey === attemptKey) {
    return { triggered: false, reason: 'already_failed_waiting_env_change' };
  }

  console.log(`[email-scheduler] Mengirim email rekap terjadwal (${slotKey})...`);
  try {
    const res = await sendRekapEmail({
      recipientEmail: config.recipientEmail,
      sentKey: slotKey,
    });
    state.lastFailedAttemptKey = null;
    console.log(`[email-scheduler] Email rekap terkirim ke ${res.recipient}.`);
    return { triggered: true, reason: `sent_${slotKey}` };
  } catch (err) {
    state.lastFailedAttemptKey = attemptKey;
    const errMessage = err instanceof Error ? err.message : String(err);
    console.error('[email-scheduler] Gagal mengirim email:', errMessage);
    return { triggered: false, reason: 'send_failed' };
  }
}

// shortcut: in-process setInterval requires a running Node server; for serverless hosting, call POST /api/email/send?mode=scheduled from an external cron.
export function ensureEmailSchedulerStarted(): void {
  if (process.env.VERCEL) return;
  const state = getSchedulerState();
  if (state.timer) {
    clearInterval(state.timer);
  }

  const executeTick = async () => {
    if (state.runningTick) return;
    state.runningTick = true;
    try {
      await runScheduledEmailTick();
    } catch (err) {
      console.error('[email-scheduler] Tick gagal:', err);
    } finally {
      state.runningTick = false;
    }
  };

  state.timer = setInterval(executeTick, 10_000);
  state.timer.unref?.();
  void executeTick();
}
