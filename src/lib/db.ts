import { createClient, type Client } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { readEnv } from './env';
import { findStudentByNim, type HurufMutu, type TaskKey } from './students';
import { evaluateEligibility, type AdminTaskGrade, type RegistrationSummaryItem } from './rules';

const INITIAL_SEED_BATCHES: ReadonlyArray<{ key: string; nims: readonly string[] }> = [
  {
    key: 'initial_registrations_2026_12_27_v1',
    nims: [
      '2601011',
      '2613207',
      '2607908',
      '2607198',
      '2613276',
      '2613693',
      '2606502',
      '2611136',
      '2608902',
      '2613491',
      '2604750',
    ],
  },
  {
    key: 'initial_registrations_2026_12_27_v2',
    nims: ['2613888'],
  },
];

export const INITIAL_REGISTERED_NIMS: readonly string[] = INITIAL_SEED_BATCHES.flatMap(
  (batch) => batch.nims
);

let clientInstance: Client | null = null;
let schemaReadyPromise: Promise<void> | null = null;
let loggedVercelTmpFallback = false;

export function resolveDbConfig() {
  const rawUrl = readEnv('TURSO_DATABASE_URL');
  const rawToken = readEnv('TURSO_AUTH_TOKEN');
  const isVercel = Boolean(process.env.VERCEL);

  let url = rawUrl || 'file:./data/pendataan.db';
  if (isVercel && (!rawUrl || (url.startsWith('file:') && !url.startsWith('file:/tmp/')))) {
    url = 'file:/tmp/pendataan.db';
    if (!loggedVercelTmpFallback) {
      loggedVercelTmpFallback = true;
      console.warn(
        '[db] TURSO_DATABASE_URL belum diarahkan ke libsql:// di Vercel; menggunakan /tmp/pendataan.db sementara.'
      );
    }
  }

  const isLocalFile = url.startsWith('file:');
  if (isLocalFile) {
    const filePath = url.replace(/^file:/, '');
    const dir = path.dirname(path.resolve(process.cwd(), filePath));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  return {
    url,
    authToken: rawToken.length > 0 ? rawToken : undefined,
    mode: isLocalFile ? ('local' as const) : ('turso' as const),
  };
}

export function getDbMode(): 'turso' | 'local' {
  return resolveDbConfig().mode;
}

export function getDbClient(): Client {
  if (!clientInstance) {
    const { url, authToken } = resolveDbConfig();
    clientInstance = createClient({
      url,
      authToken,
    });
  }
  return clientInstance;
}

export function resetDbConnection(): void {
  clientInstance?.close();
  clientInstance = null;
  schemaReadyPromise = null;
}

async function seedInitialRegistrations(db: Client): Promise<void> {
  for (const batch of INITIAL_SEED_BATCHES) {
    const existingSeed = await db.execute({
      sql: 'SELECT value FROM app_meta WHERE key = ? LIMIT 1',
      args: [batch.key],
    });
    if (existingSeed.rows.length > 0) {
      continue;
    }

    for (const nim of batch.nims) {
      const student = findStudentByNim(nim);
      if (!student) continue;
      const eligibility = evaluateEligibility(student);
      if (!eligibility.eligible || eligibility.category === 'ineligible') continue;

      await db.execute({
        sql: `
          INSERT INTO registrations (nim, nama, huruf_mutu, nilai_akhir, kategori, missing_scores_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, '{}', datetime('now'), datetime('now'))
          ON CONFLICT(nim) DO NOTHING
        `,
        args: [
          student.nim,
          student.nama,
          student.hurufMutu,
          student.nilaiAkhir,
          eligibility.category,
        ],
      });
    }

    await db.execute({
      sql: `
        INSERT INTO app_meta (key, value, updated_at)
        VALUES (?, '1', datetime('now'))
        ON CONFLICT(key) DO NOTHING
      `,
      args: [batch.key],
    });
  }
}

export async function ensureDbSchema(): Promise<Client> {
  const db = getDbClient();
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await db.execute('PRAGMA foreign_keys = ON');
      await db.execute(`
        CREATE TABLE IF NOT EXISTS registrations (
          nim TEXT PRIMARY KEY,
          nama TEXT NOT NULL,
          huruf_mutu TEXT NOT NULL,
          nilai_akhir REAL NOT NULL,
          kategori TEXT NOT NULL CHECK(kategori IN ('perbaikan', 'remedial')),
          missing_scores_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS task_pdfs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          nim TEXT NOT NULL,
          task_key TEXT NOT NULL,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL DEFAULT 'application/pdf',
          file_size INTEGER NOT NULL,
          pdf_base64 TEXT NOT NULL,
          uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(nim, task_key),
          FOREIGN KEY (nim) REFERENCES registrations(nim) ON DELETE CASCADE
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS email_schedule_config (
          id INTEGER PRIMARY KEY CHECK(id = 1),
          enabled INTEGER NOT NULL DEFAULT 0,
          send_time TEXT NOT NULL DEFAULT '18:00',
          timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
          recipient_email TEXT NOT NULL DEFAULT '',
          last_sent_key TEXT,
          last_sent_at TEXT,
          last_status TEXT,
          last_error TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS admin_sessions (
          token_hash TEXT PRIMARY KEY,
          expires_at INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS admin_task_grades (
          nim TEXT NOT NULL,
          task_key TEXT NOT NULL,
          score REAL NOT NULL CHECK(score >= 0 AND score <= 100),
          note TEXT,
          graded_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (nim, task_key)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS gmail_oauth_config (
          id INTEGER PRIMARY KEY CHECK(id = 1),
          email TEXT NOT NULL,
          refresh_token TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);

      await seedInitialRegistrations(db);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
  return db;
}

export interface MissingScoreEntry {
  score?: number | null;
  note?: string;
  susulan?: boolean;
}

export type MissingScoresMap = Record<string, MissingScoreEntry>;

export interface UpsertRegistrationInput {
  nim: string;
  nama: string;
  hurufMutu: HurufMutu;
  nilaiAkhir: number;
  kategori: 'perbaikan' | 'remedial';
  missingScores: MissingScoresMap;
  pdfs: Array<{
    taskKey: string;
    fileName: string;
    fileSize: number;
    pdfBase64: string;
  }>;
}

export async function upsertRegistration(input: UpsertRegistrationInput): Promise<void> {
  const db = await ensureDbSchema();
  const missingScoresJson = JSON.stringify(input.missingScores ?? {});

  await db.execute({
    sql: `
      INSERT INTO registrations (nim, nama, huruf_mutu, nilai_akhir, kategori, missing_scores_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      ON CONFLICT(nim) DO UPDATE SET
        nama = excluded.nama,
        huruf_mutu = excluded.huruf_mutu,
        nilai_akhir = excluded.nilai_akhir,
        kategori = excluded.kategori,
        missing_scores_json = excluded.missing_scores_json,
        updated_at = datetime('now')
    `,
    args: [
      input.nim,
      input.nama,
      input.hurufMutu,
      input.nilaiAkhir,
      input.kategori,
      missingScoresJson,
    ],
  });

  for (const pdf of input.pdfs) {
    await db.execute({
      sql: `
        INSERT INTO task_pdfs (nim, task_key, file_name, mime_type, file_size, pdf_base64, uploaded_at)
        VALUES (?, ?, ?, 'application/pdf', ?, ?, datetime('now'))
        ON CONFLICT(nim, task_key) DO UPDATE SET
          file_name = excluded.file_name,
          file_size = excluded.file_size,
          pdf_base64 = excluded.pdf_base64,
          uploaded_at = datetime('now')
      `,
      args: [input.nim, pdf.taskKey, pdf.fileName, pdf.fileSize, pdf.pdfBase64],
    });
  }
}

export async function getRegistrationByNim(nim: string): Promise<RegistrationSummaryItem | null> {
  const db = await ensureDbSchema();
  const regResult = await db.execute({
    sql: `
      SELECT nim, nama, huruf_mutu, nilai_akhir, kategori, missing_scores_json, created_at, updated_at
      FROM registrations
      WHERE nim = ?
      LIMIT 1
    `,
    args: [nim],
  });

  if (regResult.rows.length === 0) {
    return null;
  }

  const row = regResult.rows[0];
  const pdfResult = await db.execute({
    sql: `
      SELECT id, task_key, file_name, file_size
      FROM task_pdfs
      WHERE nim = ?
      ORDER BY task_key ASC
    `,
    args: [nim],
  });

  const pdfFiles = pdfResult.rows.map((p) => ({
    id: Number(p.id),
    taskKey: String(p.task_key),
    fileName: String(p.file_name),
    fileSize: Number(p.file_size),
  }));

  let parsedMissing: MissingScoresMap = {};
  try {
    parsedMissing = JSON.parse(String(row.missing_scores_json || '{}'));
  } catch {
    parsedMissing = {};
  }

  const adminGrades = await getAdminTaskGradesByNim(nim);

  return {
    nim: String(row.nim),
    nama: String(row.nama),
    hurufMutu: String(row.huruf_mutu) as HurufMutu,
    nilaiAkhir: Number(row.nilai_akhir),
    kategori: String(row.kategori) as 'perbaikan' | 'remedial',
    missingScoresObject: parsedMissing,
    pdfCount: pdfFiles.length,
    pdfFiles,
    adminGrades,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listRegistrations(): Promise<RegistrationSummaryItem[]> {
  const db = await ensureDbSchema();
  const regResult = await db.execute(`
    SELECT nim, nama, huruf_mutu, nilai_akhir, kategori, missing_scores_json, created_at, updated_at
    FROM registrations
    ORDER BY created_at ASC, rowid ASC
  `);

  const pdfResult = await db.execute(`
    SELECT id, nim, task_key, file_name, file_size
    FROM task_pdfs
    ORDER BY task_key ASC
  `);

  const pdfsByNim = new Map<string, Array<{ id: number; taskKey: string; fileName: string; fileSize: number }>>();
  for (const p of pdfResult.rows) {
    const nim = String(p.nim);
    const list = pdfsByNim.get(nim) ?? [];
    list.push({
      id: Number(p.id),
      taskKey: String(p.task_key),
      fileName: String(p.file_name),
      fileSize: Number(p.file_size),
    });
    pdfsByNim.set(nim, list);
  }

  const allAdminGrades = await listAllAdminTaskGrades();

  return regResult.rows.map((row) => {
    const nim = String(row.nim);
    const pdfFiles = pdfsByNim.get(nim) ?? [];
    let parsedMissing: MissingScoresMap = {};
    try {
      parsedMissing = JSON.parse(String(row.missing_scores_json || '{}'));
    } catch {
      parsedMissing = {};
    }

    return {
      nim,
      nama: String(row.nama),
      hurufMutu: String(row.huruf_mutu) as HurufMutu,
      nilaiAkhir: Number(row.nilai_akhir),
      kategori: String(row.kategori) as 'perbaikan' | 'remedial',
      missingScoresObject: parsedMissing,
      pdfCount: pdfFiles.length,
      pdfFiles,
      adminGrades: allAdminGrades[nim] ?? {},
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

export async function deleteRegistration(nim: string): Promise<boolean> {
  const db = await ensureDbSchema();
  const result = await db.execute({
    sql: 'DELETE FROM registrations WHERE nim = ?',
    args: [nim],
  });
  return (result.rowsAffected ?? 0) > 0;
}

export async function getTaskPdfById(id: number): Promise<{
  fileName: string;
  mimeType: string;
  buffer: Buffer;
} | null> {
  const db = await ensureDbSchema();
  const result = await db.execute({
    sql: 'SELECT file_name, mime_type, pdf_base64 FROM task_pdfs WHERE id = ? LIMIT 1',
    args: [id],
  });

  if (result.rows.length === 0) {
    return null;
  }

  const row = result.rows[0];
  return {
    fileName: String(row.file_name),
    mimeType: String(row.mime_type || 'application/pdf'),
    buffer: Buffer.from(String(row.pdf_base64), 'base64'),
  };
}

export interface EmailDeliveryState {
  lastSentKey: string | null;
  lastSentAt: string | null;
  lastStatus: 'sent' | 'error' | null;
  lastError: string | null;
  updatedAt: string | null;
}

export async function getEmailDeliveryState(): Promise<EmailDeliveryState> {
  const db = await ensureDbSchema();
  const result = await db.execute(
    'SELECT last_sent_key, last_sent_at, last_status, last_error, updated_at FROM email_schedule_config WHERE id = 1 LIMIT 1'
  );

  if (result.rows.length === 0) {
    return {
      lastSentKey: null,
      lastSentAt: null,
      lastStatus: null,
      lastError: null,
      updatedAt: null,
    };
  }

  const row = result.rows[0];
  const rawStatus = row.last_status ? String(row.last_status) : null;
  return {
    lastSentKey: row.last_sent_key ? String(row.last_sent_key) : null,
    lastSentAt: row.last_sent_at ? String(row.last_sent_at) : null,
    lastStatus: rawStatus === 'sent' || rawStatus === 'error' ? rawStatus : null,
    lastError: row.last_error ? String(row.last_error) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function recordEmailSendResult(input: {
  sendTime: string;
  recipientEmail: string;
  enabled: boolean;
  status: 'sent' | 'error';
  sentKey?: string;
  error?: string | null;
}): Promise<EmailDeliveryState> {
  const db = await ensureDbSchema();
  const current = await getEmailDeliveryState();
  const nextSentKey = input.sentKey ?? current.lastSentKey;
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `
      INSERT INTO email_schedule_config (
        id, enabled, send_time, timezone, recipient_email,
        last_sent_key, last_sent_at, last_status, last_error, updated_at
      )
      VALUES (1, ?, ?, 'Asia/Jakarta', ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        enabled = excluded.enabled,
        send_time = excluded.send_time,
        recipient_email = excluded.recipient_email,
        last_sent_key = excluded.last_sent_key,
        last_sent_at = excluded.last_sent_at,
        last_status = excluded.last_status,
        last_error = excluded.last_error,
        updated_at = datetime('now')
    `,
    args: [
      input.enabled ? 1 : 0,
      input.sendTime,
      input.recipientEmail.trim(),
      nextSentKey,
      nowIso,
      input.status,
      input.error ? input.error.slice(0, 300) : null,
    ],
  });

  return getEmailDeliveryState();
}

export async function createAdminSessionRecord(
  tokenHash: string,
  expiresAtMs: number
): Promise<void> {
  const db = await ensureDbSchema();
  await db.execute({
    sql: 'DELETE FROM admin_sessions WHERE expires_at <= ?',
    args: [Date.now()],
  });
  await db.execute({
    sql: `
      INSERT INTO admin_sessions (token_hash, expires_at, created_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(token_hash) DO UPDATE SET expires_at = excluded.expires_at
    `,
    args: [tokenHash, expiresAtMs],
  });
}

export async function isValidAdminSessionHash(
  tokenHash: string,
  nowMs = Date.now()
): Promise<boolean> {
  const db = await ensureDbSchema();
  const result = await db.execute({
    sql: 'SELECT expires_at FROM admin_sessions WHERE token_hash = ? LIMIT 1',
    args: [tokenHash],
  });
  if (result.rows.length === 0) return false;
  const expiresAt = Number(result.rows[0].expires_at);
  if (expiresAt <= nowMs) {
    await deleteAdminSessionHash(tokenHash);
    return false;
  }
  return true;
}

export async function deleteAdminSessionHash(tokenHash: string): Promise<void> {
  const db = await ensureDbSchema();
  await db.execute({
    sql: 'DELETE FROM admin_sessions WHERE token_hash = ?',
    args: [tokenHash],
  });
}

export async function getAdminTaskGradesByNim(
  nim: string
): Promise<Record<string, AdminTaskGrade>> {
  const db = await ensureDbSchema();
  const result = await db.execute({
    sql: `
      SELECT task_key, score, note, graded_at
      FROM admin_task_grades
      WHERE nim = ?
      ORDER BY task_key ASC
    `,
    args: [nim],
  });

  const map: Record<string, AdminTaskGrade> = {};
  for (const row of result.rows) {
    const taskKey = String(row.task_key) as TaskKey;
    map[taskKey] = {
      taskKey,
      score: Number(row.score),
      note: row.note ? String(row.note) : null,
      gradedAt: String(row.graded_at),
    };
  }
  return map;
}

export async function listAllAdminTaskGrades(): Promise<
  Record<string, Record<string, AdminTaskGrade>>
> {
  const db = await ensureDbSchema();
  const result = await db.execute(`
    SELECT nim, task_key, score, note, graded_at
    FROM admin_task_grades
    ORDER BY nim ASC, task_key ASC
  `);

  const grouped: Record<string, Record<string, AdminTaskGrade>> = {};
  for (const row of result.rows) {
    const nim = String(row.nim);
    const taskKey = String(row.task_key) as TaskKey;
    if (!grouped[nim]) grouped[nim] = {};
    grouped[nim][taskKey] = {
      taskKey,
      score: Number(row.score),
      note: row.note ? String(row.note) : null,
      gradedAt: String(row.graded_at),
    };
  }
  return grouped;
}

export async function upsertAdminTaskGrades(
  nim: string,
  entries: Array<{ taskKey: TaskKey; score: number; note?: string | null }>
): Promise<Record<string, AdminTaskGrade>> {
  const db = await ensureDbSchema();
  for (const entry of entries) {
    await db.execute({
      sql: `
        INSERT INTO admin_task_grades (nim, task_key, score, note, graded_at)
        VALUES (?, ?, ?, ?, datetime('now'))
        ON CONFLICT(nim, task_key) DO UPDATE SET
          score = excluded.score,
          note = excluded.note,
          graded_at = datetime('now')
      `,
      args: [nim, entry.taskKey, entry.score, entry.note ? entry.note.trim() : null],
    });
  }
  return getAdminTaskGradesByNim(nim);
}

export async function deleteAdminTaskGrade(
  nim: string,
  taskKey: TaskKey
): Promise<Record<string, AdminTaskGrade>> {
  const db = await ensureDbSchema();
  await db.execute({
    sql: 'DELETE FROM admin_task_grades WHERE nim = ? AND task_key = ?',
    args: [nim, taskKey],
  });
  return getAdminTaskGradesByNim(nim);
}

export interface StoredGmailOAuth {
  email: string;
  refreshToken: string;
  updatedAt: string;
}

export async function getStoredGmailOAuth(): Promise<StoredGmailOAuth | null> {
  const db = await ensureDbSchema();
  const result = await db.execute(
    'SELECT email, refresh_token, updated_at FROM gmail_oauth_config WHERE id = 1 LIMIT 1'
  );
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  const email = String(row.email || '').trim();
  const refreshToken = String(row.refresh_token || '').trim();
  if (!email || !refreshToken) return null;
  return {
    email,
    refreshToken,
    updatedAt: String(row.updated_at || ''),
  };
}

export async function saveStoredGmailOAuth(
  email: string,
  refreshToken: string
): Promise<void> {
  const db = await ensureDbSchema();
  await db.execute({
    sql: `
      INSERT INTO gmail_oauth_config (id, email, refresh_token, updated_at)
      VALUES (1, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        email = excluded.email,
        refresh_token = excluded.refresh_token,
        updated_at = datetime('now')
    `,
    args: [email.trim(), refreshToken.trim()],
  });
}

export async function clearStoredGmailOAuth(): Promise<void> {
  const db = await ensureDbSchema();
  await db.execute('DELETE FROM gmail_oauth_config WHERE id = 1');
}
