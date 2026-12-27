import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  deleteRegistration,
  INITIAL_REGISTERED_NIMS,
  listRegistrations,
  resetDbConnection,
  resolveDbConfig,
} from '../src/lib/db.ts';
import {
  applyAdminGradesToStudent,
  buildKangIlyasWhatsAppMessage,
  buildKangIlyasWhatsAppUrl,
  evaluateEligibility,
  normalizeWhatsAppNumber,
  toPublicRegistration,
} from '../src/lib/rules.ts';
import { findStudentByNim } from '../src/lib/students.ts';
import {
  buildGoogleOAuthUrl,
  formatRekapEmail,
  getJakartaNowParts,
  isValidTimeHHMM,
  isWithinScheduleWindow,
  normalizeAppPassword,
  parseRecipientEmails,
  verifyEmailAdminSecret,
} from '../src/lib/email.ts';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
  verifyAdminPassword,
} from '../src/lib/admin-auth.ts';

test('normalizeWhatsAppNumber converts local 08 prefix to 628 and strips symbols', () => {
  assert.equal(normalizeWhatsAppNumber('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWhatsAppNumber('+62 812 3456 7890'), '6281234567890');
  assert.equal(normalizeWhatsAppNumber(''), '');
});

test('buildKangIlyasWhatsAppUrl changes message before and after NIM validation', () => {
  const genericUrl = buildKangIlyasWhatsAppUrl('081234567890', null);
  assert.ok(genericUrl.startsWith('https://wa.me/6281234567890?text='));
  assert.ok(decodeURIComponent(genericUrl).includes('Halo Kang Ilyas'));
  assert.ok(!decodeURIComponent(genericUrl).includes('perkenalkan saya'));

  const introMsg = buildKangIlyasWhatsAppMessage({
    nama: 'Budi Santoso',
    nim: '2612446',
    kategoriLabel: 'Ujian Perbaikan Nilai',
    missingKeys: ['T5', 'UAS'],
  });
  assert.ok(introMsg.includes('perkenalkan saya Budi Santoso (NIM 2612446)'));
  assert.ok(introMsg.includes('Ujian Perbaikan Nilai'));
  assert.ok(introMsg.includes('T5, UAS'));

  const fallbackUrl = buildKangIlyasWhatsAppUrl('', {
    nama: 'Budi Santoso',
    nim: '2612446',
  });
  assert.ok(fallbackUrl.startsWith('https://wa.me/?text='));
});

test('applyAdminGradesToStudent updates task score without changing initial nilaiAkhir or hurufMutu', () => {
  const student = findStudentByNim('2604750');
  assert.ok(student);
  assert.equal(student.tugas.T3, 0);
  const updated = applyAdminGradesToStudent(student, { T3: { score: 88 } });

  assert.equal(updated.tugas.T3, 88);
  assert.equal(updated.nilaiAkhir, student.nilaiAkhir);
  assert.equal(updated.hurufMutu, student.hurufMutu);

  const eligibility = evaluateEligibility(updated);
  assert.ok(!eligibility.missingTasks.includes('T3'));
  assert.ok(eligibility.missingTasks.includes('T5'));
});

test('email schedule time and recipient validators reject malformed input', () => {
  assert.equal(isValidTimeHHMM('18:00'), true);
  assert.equal(isValidTimeHHMM('00:05'), true);
  assert.equal(isValidTimeHHMM('24:00'), false);
  assert.equal(isValidTimeHHMM('8:00'), false);

  assert.deepEqual(parseRecipientEmails('dosen@upi.edu'), ['dosen@upi.edu']);
  assert.deepEqual(parseRecipientEmails('a@upi.edu, b@gmail.com'), [
    'a@upi.edu',
    'b@gmail.com',
  ]);
  assert.deepEqual(parseRecipientEmails('invalid-email'), []);
  assert.deepEqual(parseRecipientEmails('a@upi.edu\r\nBcc:evil@x.com'), []);
});

test('getJakartaNowParts formats midnight in WIB as 00:xx, never 24:xx', () => {
  const midnightWib = getJakartaNowParts(new Date('2026-12-27T17:05:00Z'));
  assert.equal(midnightWib.dateStr, '2026-12-28');
  assert.equal(midnightWib.timeStr, '00:05');
});

test('formatRekapEmail groups perbaikan and remedial, includes admin grades, and escapes HTML', () => {
  const email = formatRekapEmail(
    [
      {
        nim: '2600001',
        nama: 'Ani <script>',
        hurufMutu: 'B',
        nilaiAkhir: 78.5,
        kategori: 'perbaikan',
        missingScoresObject: {},
        pdfCount: 0,
        pdfFiles: [],
        adminGrades: {
          T2: { taskKey: 'T2', score: 90, note: 'Lengkap', gradedAt: '2026-12-27' },
        },
        createdAt: '2026-12-27T00:00:00Z',
        updatedAt: '2026-12-27T00:00:00Z',
      },
      {
        nim: '2600002',
        nama: 'Budi Remedial',
        hurufMutu: 'D',
        nilaiAkhir: 52.0,
        kategori: 'remedial',
        missingScoresObject: { UAS: { susulan: true } },
        pdfCount: 1,
        pdfFiles: [{ id: 1, taskKey: 'T3', fileName: 't3.pdf', fileSize: 1024 }],
        adminGrades: {},
        createdAt: '2026-12-27T00:00:00Z',
        updatedAt: '2026-12-27T00:00:00Z',
      },
    ],
    '27/12/2026 18:00 WIB'
  );

  assert.ok(email.text.includes('Ani <script> (2600001)'));
  assert.ok(email.text.includes('Nilai Tugas Admin: T2=90'));
  assert.ok(email.text.includes('Budi Remedial (2600002)'));
  assert.ok(email.text.includes('PDF: T3'));
  assert.ok(email.text.includes('UAS: Susulan'));
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('Ani &lt;script&gt;'));
});

test('isWithinScheduleWindow matches 5-minute window and rejects outside slots', () => {
  assert.equal(isWithinScheduleWindow('18:00', '18:00'), true);
  assert.equal(isWithinScheduleWindow('18:04', '18:00'), true);
  assert.equal(isWithinScheduleWindow('17:59', '18:00'), false);
  assert.equal(isWithinScheduleWindow('18:05', '18:00'), false);
  assert.equal(isWithinScheduleWindow('19:00', '18:00'), false);
});

test('admin password check and login rate limiter enforce security bounds', () => {
  const prevPass = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = 'secure-password-123';
  try {
    assert.equal(verifyAdminPassword('secure-password-123'), true);
    assert.equal(verifyAdminPassword('wrong-password-123'), false);
    assert.equal(verifyAdminPassword(''), false);

    const ip = '192.0.2.55';
    clearLoginFailures(ip);
    const base = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      assert.equal(checkLoginRateLimit(ip, base + i * 1000).allowed, true);
      recordLoginFailure(ip, base + i * 1000);
    }
    const blocked = checkLoginRateLimit(ip, base + 6000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec > 0);
    clearLoginFailures(ip);
  } finally {
    if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevPass;
  }
});

test('buildGoogleOAuthUrl produces offline gmail.send consent URL', () => {
  const prevId = process.env.GMAIL_CLIENT_ID;
  const prevSecret = process.env.GMAIL_CLIENT_SECRET;
  process.env.GMAIL_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  process.env.GMAIL_CLIENT_SECRET = 'test-client-secret';
  try {
    const authUrl = buildGoogleOAuthUrl(
      'http://localhost:4321/api/admin/gmail/callback',
      'state-xyz'
    );
    const parsed = new URL(authUrl);
    assert.equal(parsed.origin, 'https://accounts.google.com');
    assert.equal(parsed.searchParams.get('access_type'), 'offline');
    assert.equal(parsed.searchParams.get('prompt'), 'consent');
    assert.equal(parsed.searchParams.get('state'), 'state-xyz');
    assert.ok(
      parsed.searchParams.get('scope')?.includes('https://www.googleapis.com/auth/gmail.send')
    );
  } finally {
    if (prevId === undefined) delete process.env.GMAIL_CLIENT_ID;
    else process.env.GMAIL_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GMAIL_CLIENT_SECRET;
    else process.env.GMAIL_CLIENT_SECRET = prevSecret;
  }
});

test('normalizeAppPassword strips spaces from 16-character Google App Password', () => {
  assert.equal(normalizeAppPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop');
  assert.equal(normalizeAppPassword('abcd efgh ijkl mnop').length, 16);
});

test('auto-seeds initial exam registrations once in exact order without resurrecting deletions', async () => {
  const prevUrl = process.env.TURSO_DATABASE_URL;
  const tmpDb = path.join(os.tmpdir(), `pendataan-seed-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.TURSO_DATABASE_URL = `file:${tmpDb}`;
  resetDbConnection();

  try {
    const initial = await listRegistrations();
    assert.equal(initial.length, INITIAL_REGISTERED_NIMS.length);
    assert.equal(initial.length, 12);

    const perbaikanNims = initial.filter((r) => r.kategori === 'perbaikan').map((r) => r.nim);
    const remedialNims = initial.filter((r) => r.kategori === 'remedial').map((r) => r.nim);

    assert.deepEqual(perbaikanNims, ['2601011', '2613207']);
    assert.deepEqual(remedialNims, [
      '2607908',
      '2607198',
      '2613276',
      '2613693',
      '2606502',
      '2611136',
      '2608902',
      '2613491',
      '2604750',
      '2613888',
    ]);

    await deleteRegistration('2601011');
    resetDbConnection();

    const afterRestart = await listRegistrations();
    assert.equal(afterRestart.length, 11);
    assert.ok(!afterRestart.some((r) => r.nim === '2601011'));
  } finally {
    resetDbConnection();
    if (prevUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = prevUrl;
    for (const suffix of ['', '-shm', '-wal']) {
      fs.rmSync(`${tmpDb}${suffix}`, { force: true });
    }
  }
});

test('verifyEmailAdminSecret accepts Vercel CRON_SECRET Bearer and x-email-secret', () => {
  const prevCron = process.env.CRON_SECRET;
  const prevAdmin = process.env.EMAIL_ADMIN_SECRET;
  process.env.CRON_SECRET = 'vercel-cron-secret-123';
  process.env.EMAIL_ADMIN_SECRET = 'custom-admin-secret-456';
  try {
    assert.equal(
      verifyEmailAdminSecret(
        new Request('https://example.vercel.app/api/email/cron', {
          headers: { authorization: 'Bearer vercel-cron-secret-123' },
        })
      ),
      true
    );
    assert.equal(
      verifyEmailAdminSecret(
        new Request('https://example.vercel.app/api/email/send', {
          headers: { 'x-email-secret': 'custom-admin-secret-456' },
        })
      ),
      true
    );
    assert.equal(
      verifyEmailAdminSecret(
        new Request('https://example.vercel.app/api/email/cron', {
          headers: { authorization: 'Bearer wrong-secret' },
        })
      ),
      false
    );
  } finally {
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
    if (prevAdmin === undefined) delete process.env.EMAIL_ADMIN_SECRET;
    else process.env.EMAIL_ADMIN_SECRET = prevAdmin;
  }
});

test('resolveDbConfig falls back to /tmp on Vercel for local file URLs and keeps Turso URLs', () => {
  const prevVercel = process.env.VERCEL;
  const prevUrl = process.env.TURSO_DATABASE_URL;
  process.env.VERCEL = '1';
  try {
    process.env.TURSO_DATABASE_URL = 'file:./data/pendataan.db';
    const fallbackCfg = resolveDbConfig();
    assert.equal(fallbackCfg.url, 'file:/tmp/pendataan.db');
    assert.equal(fallbackCfg.mode, 'local');

    process.env.TURSO_DATABASE_URL = 'libsql://example-db.turso.io';
    const tursoCfg = resolveDbConfig();
    assert.equal(tursoCfg.url, 'libsql://example-db.turso.io');
    assert.equal(tursoCfg.mode, 'turso');
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevUrl === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = prevUrl;
  }
});

test('isWithinScheduleWindow supports 60-minute Vercel Hobby cron jitter window', () => {
  assert.equal(isWithinScheduleWindow('18:42', '18:00', 60), true);
  assert.equal(isWithinScheduleWindow('19:00', '18:00', 60), false);
});

test('toPublicRegistration strips nim, nilaiAkhir, hurufMutu, exam scores, and task score values', () => {
  const pub = toPublicRegistration({
    nim: '2604750',
    nama: 'Galang Jihad Muhammad',
    hurufMutu: 'D',
    nilaiAkhir: 55.87,
    kategori: 'remedial',
    missingScoresObject: {
      UAS: { score: 38, note: 'rahasia' },
      PRA_UAS: { susulan: true },
    },
    pdfCount: 1,
    pdfFiles: [{ id: 1, taskKey: 'T3', fileName: 't3.pdf', fileSize: 1024 }],
    adminGrades: {
      T3: { taskKey: 'T3', score: 100, note: 'Lengkap', gradedAt: '2026-12-27' },
    },
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
  });

  assert.equal('nim' in pub, false);
  assert.equal('hurufMutu' in pub, false);
  assert.equal('nilaiAkhir' in pub, false);
  assert.equal('adminGrades' in pub, false);
  assert.deepEqual(pub.gradedTasks, ['T3']);
  assert.deepEqual(pub.missingScoresObject.UAS, { hasScore: true });
  assert.deepEqual(pub.missingScoresObject.PRA_UAS, { susulan: true });
});
