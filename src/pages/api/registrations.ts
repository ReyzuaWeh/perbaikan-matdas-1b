import type { APIRoute } from 'astro';
import { findStudentByNim } from '../../lib/students';
import {
  applyAdminGradesToStudent,
  evaluateEligibility,
  toPublicRegistration,
} from '../../lib/rules';
import {
  deleteRegistration,
  getAdminTaskGradesByNim,
  getDbMode,
  getRegistrationByNim,
  listRegistrations,
  upsertRegistration,
  type MissingScoresMap,
} from '../../lib/db';

const MAX_PDF_BYTES = 4 * 1024 * 1024; // 4 MB per PDF file

export const GET: APIRoute = async () => {
  try {
    const registrations = (await listRegistrations()).map(toPublicRegistration);
    const perbaikan = registrations.filter((r) => r.kategori === 'perbaikan').length;
    const remedial = registrations.filter((r) => r.kategori === 'remedial').length;

    return new Response(
      JSON.stringify({
        registrations,
        counts: {
          perbaikan,
          remedial,
          total: registrations.length,
        },
        dbMode: getDbMode(),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('GET /api/registrations failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal memuat data peserta dari database.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const contentType = request.headers.get('content-type') || '';
    let nim = '';
    let missingScores: MissingScoresMap = {};
    const uploadedPdfs: Array<{
      taskKey: string;
      fileName: string;
      fileSize: number;
      pdfBase64: string;
    }> = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      nim = String(formData.get('nim') || '').trim();
      const rawMissingScores = String(formData.get('missingScores') || '{}');
      try {
        missingScores = JSON.parse(rawMissingScores);
      } catch {
        return new Response(
          JSON.stringify({ error: 'Format data nilai tambahan tidak valid.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      for (const [fieldName, value] of formData.entries()) {
        if (!fieldName.startsWith('pdf_')) continue;
        if (!(value instanceof File) || value.size === 0) continue;

        const taskKey = fieldName.slice(4).trim();
        const isPdfName = value.name.toLowerCase().endsWith('.pdf');
        const isPdfMime = value.type === 'application/pdf' || value.type === '';
        if (!isPdfName && !isPdfMime) {
          return new Response(
            JSON.stringify({ error: `Berkas untuk ${taskKey} harus berformat PDF (.pdf).` }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (value.size > MAX_PDF_BYTES) {
          return new Response(
            JSON.stringify({ error: `Ukuran PDF ${taskKey} melebihi batas maksimal 4 MB.` }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const arrayBuffer = await value.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        // Basic PDF magic header verification (%PDF-)
        if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
          return new Response(
            JSON.stringify({ error: `Berkas "${value.name}" bukan dokumen PDF yang valid.` }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        uploadedPdfs.push({
          taskKey,
          fileName: value.name,
          fileSize: value.size,
          pdfBase64: buffer.toString('base64'),
        });
      }
    } else {
      const body = await request.json();
      nim = String(body.nim || '').trim();
      missingScores = body.missingScores || {};
    }

    const baseStudent = findStudentByNim(nim);
    if (!baseStudent) {
      return new Response(
        JSON.stringify({ error: 'NIM tidak ditemukan dalam data mahasiswa.' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const adminGrades = await getAdminTaskGradesByNim(baseStudent.nim);
    const student = applyAdminGradesToStudent(baseStudent, adminGrades);
    const eligibility = evaluateEligibility(student);
    if (!eligibility.eligible || eligibility.category === 'ineligible') {
      return new Response(
        JSON.stringify({ error: eligibility.reason }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Verify all missing tasks have either a new PDF upload or an existing PDF in DB
    const existing = await getRegistrationByNim(student.nim);
    const existingPdfKeys = new Set(existing?.pdfFiles.map((f) => f.taskKey) ?? []);
    const uploadedPdfKeys = new Set(uploadedPdfs.map((f) => f.taskKey));

    const missingPdfTasks = eligibility.missingTasks.filter(
      (taskKey) => !uploadedPdfKeys.has(taskKey) && !existingPdfKeys.has(taskKey)
    );

    if (missingPdfTasks.length > 0) {
      return new Response(
        JSON.stringify({
          error: `Mohon unggah dokumen PDF untuk tugas yang masih kosong: ${missingPdfTasks.join(', ')}.`,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Verify missing exam scores (e.g., UAS / Pra UAS) have an entry (score or susulan)
    const missingExamComponents = eligibility.missingScores.filter((item) => item.type === 'ujian');
    for (const comp of missingExamComponents) {
      const entry = missingScores[comp.key];
      const hasScore =
        entry &&
        entry.score !== null &&
        entry.score !== undefined &&
        !Number.isNaN(Number(entry.score)) &&
        Number(entry.score) >= 0 &&
        Number(entry.score) <= 100;
      const isSusulan = Boolean(entry?.susulan);

      if (!hasScore && !isSusulan) {
        return new Response(
          JSON.stringify({
            error: `Mohon isi nilai ${comp.label} atau pilih opsi Ujian Susulan terlebih dahulu.`,
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // Sanitize missingScores object before persisting to Turso DB
    const sanitizedMissingScores: MissingScoresMap = {};
    for (const comp of eligibility.missingScores) {
      const raw = missingScores[comp.key];
      if (!raw) continue;
      const parsedScore =
        raw.score !== null && raw.score !== undefined && String(raw.score).trim() !== ''
          ? Math.max(0, Math.min(100, Number(raw.score)))
          : null;
      sanitizedMissingScores[comp.key] = {
        score: Number.isNaN(parsedScore as number) ? null : parsedScore,
        note: raw.note ? String(raw.note).trim().slice(0, 200) : undefined,
        susulan: Boolean(raw.susulan),
      };
    }

    await upsertRegistration({
      nim: student.nim,
      nama: student.nama,
      hurufMutu: student.hurufMutu,
      nilaiAkhir: student.nilaiAkhir,
      kategori: eligibility.category,
      missingScores: sanitizedMissingScores,
      pdfs: uploadedPdfs,
    });

    const saved = await getRegistrationByNim(student.nim);
    const registrations = (await listRegistrations()).map(toPublicRegistration);

    return new Response(
      JSON.stringify({
        registration: saved,
        registrations,
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('POST /api/registrations failed:', error);
    return new Response(
      JSON.stringify({ error: 'Terjadi kesalahan saat menyimpan pendaftaran ke database.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const DELETE: APIRoute = async ({ url }) => {
  try {
    const nim = (url.searchParams.get('nim') || '').trim();
    if (!nim) {
      return new Response(
        JSON.stringify({ error: 'Parameter NIM diperlukan.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    await deleteRegistration(nim);
    const registrations = (await listRegistrations()).map(toPublicRegistration);

    return new Response(
      JSON.stringify({
        deleted: true,
        registrations,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('DELETE /api/registrations failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal membatalkan pendaftaran.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
