import type { APIRoute } from 'astro';
import { requireAdminApi } from '../../../lib/admin-auth';
import { listAllAdminTaskGrades, listRegistrations } from '../../../lib/db';
import {
  getGmailConfigStatus,
  getLiveEmailConfig,
  resolveGmailRedirectUri,
} from '../../../lib/email';
import { STUDENTS } from '../../../lib/students';

export const GET: APIRoute = async ({ request, url }) => {
  const auth = await requireAdminApi(request, url, false);
  if (!auth.ok) return auth.response;

  try {
    const [registrations, allGrades, gmail, emailConfig] = await Promise.all([
      listRegistrations(),
      listAllAdminTaskGrades(),
      getGmailConfigStatus(),
      getLiveEmailConfig(),
    ]);

    const regByNim = new Map(registrations.map((r) => [r.nim, r]));

    const students = STUDENTS.map((student) => ({
      nim: student.nim,
      nama: student.nama,
      initialNilaiAkhir: student.nilaiAkhir,
      initialHurufMutu: student.hurufMutu,
      baseTugas: student.tugas,
      adminGrades: allGrades[student.nim] ?? {},
      registration: regByNim.get(student.nim) ?? null,
    }));

    return new Response(
      JSON.stringify({
        students,
        gmail,
        emailConfig,
        redirectUri: resolveGmailRedirectUri(request, url),
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (error) {
    console.error('GET /api/admin/students failed:', error);
    return new Response(
      JSON.stringify({ error: 'Gagal memuat data mahasiswa untuk panel admin.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
