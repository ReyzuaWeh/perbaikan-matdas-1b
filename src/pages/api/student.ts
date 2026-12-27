import type { APIRoute } from 'astro';
import { findStudentByNim } from '../../lib/students';
import { applyAdminGradesToStudent, evaluateEligibility } from '../../lib/rules';
import { getAdminTaskGradesByNim, getRegistrationByNim } from '../../lib/db';

export const GET: APIRoute = async ({ url }) => {
  const nim = (url.searchParams.get('nim') || '').trim();

  if (!nim) {
    return new Response(
      JSON.stringify({ error: 'Silakan masukkan NIM terlebih dahulu.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const baseStudent = findStudentByNim(nim);
  if (!baseStudent) {
    return new Response(
      JSON.stringify({
        error: `NIM "${nim}" tidak ditemukan dalam daftar mahasiswa. Periksa kembali dan isi ulang NIM Anda.`,
      }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const adminGrades = await getAdminTaskGradesByNim(baseStudent.nim);
  const effectiveStudent = applyAdminGradesToStudent(baseStudent, adminGrades);
  const eligibility = evaluateEligibility(effectiveStudent);
  const existingRegistration = await getRegistrationByNim(baseStudent.nim);

  return new Response(
    JSON.stringify({
      student: effectiveStudent,
      baseTugas: baseStudent.tugas,
      adminGrades,
      eligibility,
      existingRegistration,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
};
