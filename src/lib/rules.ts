import { TASK_KEYS, type HurufMutu, type StudentRecord, type TaskKey } from './students';

export type ExamCategory = 'ineligible' | 'perbaikan' | 'remedial';

export interface MissingComponent {
  key: string;
  label: string;
  type: 'tugas' | 'ujian';
  requiresPdf: boolean;
}

export interface EligibilityResult {
  category: ExamCategory;
  eligible: boolean;
  label: string;
  targetGrade: HurufMutu | null;
  minExamScore: number | null;
  reason: string;
  missingTasks: TaskKey[];
  missingScores: MissingComponent[];
  allTasksComplete: boolean;
}

const NEXT_GRADE_MAP: Partial<Record<HurufMutu, { target: HurufMutu; minScore: number }>> = {
  'B+': { target: 'A-', minScore: 86 },
  'B':  { target: 'B+', minScore: 81 },
  'B-': { target: 'B',  minScore: 76 },
  'C+': { target: 'B-', minScore: 71 },
  'C':  { target: 'C+', minScore: 66 },
};

export const EXAM_SCHEDULE = {
  hariTanggal: 'Senin, 28 Desember 2026',
  waktu: '09.00-10.40 WIB',
  kontakAdmin: 'Kang Ilyas',
} as const;

export interface ValidatedStudentContext {
  nama: string;
  nim: string;
  kategoriLabel?: string;
  missingKeys?: string[];
}

export function normalizeWhatsAppNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

export function buildKangIlyasWhatsAppMessage(
  student?: ValidatedStudentContext | null
): string {
  if (student) {
    const missingPart =
      student.missingKeys && student.missingKeys.length > 0
        ? ` (komponen belum lengkap: ${student.missingKeys.join(', ')})`
        : '';
    const categoryPart = student.kategoriLabel
      ? ` untuk ${student.kategoriLabel}`
      : '';
    return `Halo Kang Ilyas, perkenalkan saya ${student.nama} (NIM ${student.nim}). Saya izin menghubungi terkait kelengkapan tugas dan nilai${categoryPart}${missingPart}. Terima kasih.`;
  }

  return 'Halo Kang Ilyas, izin bertanya terkait kelengkapan tugas dan nilai untuk pendataan ujian perbaikan nilai dan remedial. Terima kasih.';
}

export function buildKangIlyasWhatsAppUrl(
  rawPhone: string,
  student?: ValidatedStudentContext | null
): string {
  const phone = normalizeWhatsAppNumber(rawPhone);
  const text = encodeURIComponent(buildKangIlyasWhatsAppMessage(student));
  return phone
    ? `https://wa.me/${phone}?text=${text}`
    : `https://wa.me/?text=${text}`;
}

export function evaluateEligibility(student: StudentRecord): EligibilityResult {
  const missingTasks: TaskKey[] = TASK_KEYS.filter((key) => {
    const val = student.tugas[key];
    return val === null || val === undefined || val <= 0;
  });

  const missingScores: MissingComponent[] = [
    ...missingTasks.map((taskKey) => ({
      key: taskKey,
      label: `Tugas ${taskKey.slice(1)} (${taskKey})`,
      type: 'tugas' as const,
      requiresPdf: true,
    })),
  ];

  if (student.uas === null || student.uas === undefined) {
    missingScores.push({
      key: 'UAS',
      label: 'Nilai UAS (Belum Masuk)',
      type: 'ujian',
      requiresPdf: false,
    });
  }

  if (student.praUas <= 0) {
    missingScores.push({
      key: 'PRA_UAS',
      label: 'Nilai Pra UAS (Belum Masuk)',
      type: 'ujian',
      requiresPdf: false,
    });
  }

  const allTasksComplete = missingTasks.length === 0 && missingScores.length === 0;

  if (student.hurufMutu === 'A' || student.hurufMutu === 'A-') {
    const detail =
      student.hurufMutu === 'A'
        ? 'Nilai Anda sudah A (nilai tertinggi). Anda tidak perlu dan tidak dapat mengikuti ujian perbaikan maupun remedial.'
        : 'Nilai Anda sudah A-, yang merupakan batas maksimal hasil ujian perbaikan nilai. Anda tidak perlu dan tidak dapat mengikuti ujian perbaikan maupun remedial.';

    return {
      category: 'ineligible',
      eligible: false,
      label: 'Tidak Perlu Mengikuti Ujian',
      targetGrade: null,
      minExamScore: null,
      reason: detail,
      missingTasks,
      missingScores,
      allTasksComplete,
    };
  }

  if (student.hurufMutu === 'D' || student.hurufMutu === 'E') {
    return {
      category: 'remedial',
      eligible: true,
      label: 'Ujian Remedial',
      targetGrade: 'C',
      minExamScore: 60,
      reason: `Huruf mutu Anda saat ini ${student.hurufMutu} (${student.nilaiAkhir.toFixed(2)}). Anda masuk kategori Ujian Remedial dengan huruf mutu maksimal C apabila nilai ujian remedial mencapai minimal 60.`,
      missingTasks,
      missingScores,
      allTasksComplete,
    };
  }

  const upgrade = NEXT_GRADE_MAP[student.hurufMutu]!;
  return {
    category: 'perbaikan',
    eligible: true,
    label: 'Ujian Perbaikan Nilai',
    targetGrade: upgrade.target,
    minExamScore: upgrade.minScore,
    reason: `Huruf mutu Anda saat ini ${student.hurufMutu} (${student.nilaiAkhir.toFixed(2)}). Anda masuk kategori Ujian Perbaikan Nilai dengan peningkatan maksimal 1 tingkat menjadi ${upgrade.target} (syarat nilai ujian perbaikan minimal ${upgrade.minScore}).`,
    missingTasks,
    missingScores,
    allTasksComplete,
  };
}

export interface AdminTaskGrade {
  taskKey: TaskKey;
  score: number;
  note: string | null;
  gradedAt: string;
}

export interface RegistrationSummaryItem {
  nim: string;
  nama: string;
  hurufMutu: HurufMutu;
  nilaiAkhir: number;
  kategori: 'perbaikan' | 'remedial';
  missingScoresObject: Record<string, { score?: number | null; note?: string; susulan?: boolean }>;
  pdfCount: number;
  pdfFiles: Array<{ id: number; taskKey: string; fileName: string; fileSize: number }>;
  adminGrades: Record<string, AdminTaskGrade>;
  createdAt: string;
  updatedAt: string;
}

export interface PublicMissingScoreEntry {
  susulan?: boolean;
  hasScore?: boolean;
}

export interface PublicRegistrationItem {
  nim: string;
  nama: string;
  kategori: 'perbaikan' | 'remedial';
  missingScoresObject: Record<string, PublicMissingScoreEntry>;
  pdfCount: number;
  pdfFiles: Array<{ id: number; taskKey: string; fileName: string; fileSize: number }>;
  gradedTasks: TaskKey[];
  createdAt: string;
  updatedAt: string;
}

export function toPublicRegistration(
  item: RegistrationSummaryItem
): PublicRegistrationItem {
  const publicMissing: Record<string, PublicMissingScoreEntry> = {};
  for (const [key, val] of Object.entries(item.missingScoresObject || {})) {
    const hasScore = val.score !== null && val.score !== undefined;
    if (val.susulan || hasScore) {
      publicMissing[key] = {
        ...(val.susulan ? { susulan: true } : {}),
        ...(hasScore ? { hasScore: true } : {}),
      };
    }
  }

  const gradedTasks = Object.values(item.adminGrades || {}).map((g) => g.taskKey);

  return {
    nim: item.nim,
    nama: item.nama,
    kategori: item.kategori,
    missingScoresObject: publicMissing,
    pdfCount: item.pdfCount,
    pdfFiles: item.pdfFiles,
    gradedTasks,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

// Applies admin-graded task scores without altering initial nilaiAkhir or hurufMutu.
export function applyAdminGradesToStudent(
  student: StudentRecord,
  adminGrades: Record<string, { score: number }>
): StudentRecord {
  const nextTugas = { ...student.tugas };
  for (const key of TASK_KEYS) {
    const graded = adminGrades[key];
    if (graded && Number.isFinite(graded.score)) {
      nextTugas[key] = graded.score;
    }
  }
  return {
    ...student,
    tugas: nextTugas,
  };
}
