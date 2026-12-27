import type { APIRoute } from 'astro';
import { requireAdminApi } from '../../../lib/admin-auth';
import { deleteAdminTaskGrade, upsertAdminTaskGrades } from '../../../lib/db';
import { findStudentByNim, TASK_KEYS, type TaskKey } from '../../../lib/students';

const VALID_TASK_SET = new Set<string>(TASK_KEYS);

export const POST: APIRoute = async ({ request, url }) => {
  const auth = await requireAdminApi(request, url, true);
  if (!auth.ok) return auth.response;

  let body: {
    nim?: unknown;
    grades?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ error: 'Format JSON tidak valid.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const nim = typeof body.nim === 'string' ? body.nim.trim() : '';
  const student = findStudentByNim(nim);
  if (!student) {
    return new Response(
      JSON.stringify({ error: 'NIM mahasiswa tidak ditemukan.' }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (!Array.isArray(body.grades) || body.grades.length === 0) {
    return new Response(
      JSON.stringify({ error: 'Daftar nilai tugas tidak boleh kosong.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const sanitized: Array<{ taskKey: TaskKey; score: number; note?: string | null }> = [];
  for (const item of body.grades) {
    if (!item || typeof item !== 'object') {
      return new Response(
        JSON.stringify({ error: 'Item nilai tugas tidak valid.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const rawKey = String((item as Record<string, unknown>).taskKey || '').trim();
    if (!VALID_TASK_SET.has(rawKey)) {
      return new Response(
        JSON.stringify({ error: `Kode tugas "${rawKey}" tidak valid.` }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const rawScore = Number((item as Record<string, unknown>).score);
    if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) {
      return new Response(
        JSON.stringify({ error: `Nilai ${rawKey} harus berupa angka antara 0 dan 100.` }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const rawNote = (item as Record<string, unknown>).note;
    const note =
      typeof rawNote === 'string' && rawNote.trim().length > 0
        ? rawNote.trim().slice(0, 200)
        : null;

    sanitized.push({
      taskKey: rawKey as TaskKey,
      score: Math.round(rawScore * 100) / 100,
      note,
    });
  }

  try {
    const adminGrades = await upsertAdminTaskGrades(student.nim, sanitized);
    return new Response(
      JSON.stringify({ nim: student.nim, adminGrades }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('POST /api/admin/grades failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal menyimpan nilai tugas ke database.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const auth = await requireAdminApi(request, url, true);
  if (!auth.ok) return auth.response;

  let body: { nim?: unknown; taskKey?: unknown };
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ error: 'Format JSON tidak valid.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const nim = typeof body.nim === 'string' ? body.nim.trim() : '';
  const taskKey = typeof body.taskKey === 'string' ? body.taskKey.trim() : '';
  const student = findStudentByNim(nim);
  if (!student || !VALID_TASK_SET.has(taskKey)) {
    return new Response(
      JSON.stringify({ error: 'NIM atau kode tugas tidak valid.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const adminGrades = await deleteAdminTaskGrade(student.nim, taskKey as TaskKey);
    return new Response(
      JSON.stringify({ nim: student.nim, adminGrades }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('DELETE /api/admin/grades failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal mereset nilai tugas.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
