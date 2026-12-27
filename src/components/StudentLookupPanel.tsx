import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileText,
  Upload,
  AlertCircle,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { TASK_KEYS, type StudentRecord } from '../lib/students';
import {
  buildKangIlyasWhatsAppUrl,
  EXAM_SCHEDULE,
  type AdminTaskGrade,
  type EligibilityResult,
  type PublicRegistrationItem,
  type RegistrationSummaryItem,
  type ValidatedStudentContext,
} from '../lib/rules';

interface LookupPayload {
  student: StudentRecord;
  baseTugas?: Record<string, number>;
  adminGrades?: Record<string, AdminTaskGrade>;
  eligibility: EligibilityResult;
  existingRegistration: RegistrationSummaryItem | null;
}

interface MissingInputState {
  score: string;
  note: string;
  susulan: boolean;
}

interface StudentLookupPanelProps {
  kangIlyasWhatsApp: string;
  onStudentValidated: (student: ValidatedStudentContext | null) => void;
  onRegistrationsUpdated: (registrations: PublicRegistrationItem[]) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StudentLookupPanel({
  kangIlyasWhatsApp,
  onStudentValidated,
  onRegistrationsUpdated,
}: StudentLookupPanelProps) {
  const [nimInput, setNimInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [data, setData] = useState<LookupPayload | null>(null);

  // Flow state after student is found:
  // 'decide' -> ask whether to join exam
  // 'declined' -> user opted out
  // 'form' -> fill missing tasks/scores & confirm
  // 'registered' -> already saved in DB
  const [step, setStep] = useState<'decide' | 'declined' | 'form' | 'registered'>('decide');

  const [pdfFiles, setPdfFiles] = useState<Record<string, File | null>>({});
  const [missingInputs, setMissingInputs] = useState<Record<string, MissingInputState>>({});
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  const hydrateFormFromPayload = (payload: LookupPayload) => {
    const initialMissing: Record<string, MissingInputState> = {};
    const savedMap = payload.existingRegistration?.missingScoresObject ?? {};

    for (const comp of payload.eligibility.missingScores) {
      const saved = savedMap[comp.key];
      initialMissing[comp.key] = {
        score:
          saved?.score !== null && saved?.score !== undefined
            ? String(saved.score)
            : '',
        note: saved?.note ?? '',
        susulan: Boolean(saved?.susulan),
      };
    }

    setMissingInputs(initialMissing);
    setPdfFiles({});
    setSubmitError(null);
    setSubmitNotice(null);

    if (payload.existingRegistration) {
      setStep('registered');
    } else {
      setStep('decide');
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nimInput.trim();
    if (!cleaned) {
      setLookupError('Masukkan NIM terlebih dahulu.');
      return;
    }

    setLookupLoading(true);
    setLookupError(null);
    setSubmitError(null);
    setSubmitNotice(null);

    try {
      const res = await fetch(`/api/student?nim=${encodeURIComponent(cleaned)}`);
      const json = await res.json();
      if (!res.ok) {
        setData(null);
        onStudentValidated(null);
        setLookupError(json.error || 'NIM tidak ditemukan. Silakan periksa dan isi ulang.');
        return;
      }

      const payload = json as LookupPayload;
      setData(payload);
      onStudentValidated({
        nama: payload.student.nama,
        nim: payload.student.nim,
        kategoriLabel: payload.eligibility.label,
        missingKeys: payload.eligibility.missingScores.map((c) => c.key),
      });
      hydrateFormFromPayload(payload);
    } catch {
      setLookupError('Gagal menghubungi server. Periksa koneksi lalu coba lagi.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleReset = () => {
    setData(null);
    onStudentValidated(null);
    setNimInput('');
    setLookupError(null);
    setSubmitError(null);
    setSubmitNotice(null);
    setPdfFiles({});
    setMissingInputs({});
    setStep('decide');
  };

  const existingPdfByTask = useMemo(() => {
    const map = new Map<string, { id: number; fileName: string; fileSize: number }>();
    for (const file of data?.existingRegistration?.pdfFiles ?? []) {
      map.set(file.taskKey, file);
    }
    return map;
  }, [data]);

  const handlePdfChange = (taskKey: string, file: File | null) => {
    setSubmitError(null);
    if (file) {
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        setSubmitError(`Berkas ${taskKey} harus berformat PDF (.pdf).`);
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        setSubmitError(`Ukuran PDF ${taskKey} melebihi batas 4 MB.`);
        return;
      }
    }
    setPdfFiles((prev) => ({ ...prev, [taskKey]: file }));
  };

  const updateMissingInput = (
    key: string,
    patch: Partial<MissingInputState>
  ) => {
    setSubmitError(null);
    setMissingInputs((prev) => ({
      ...prev,
      [key]: {
        score: prev[key]?.score ?? '',
        note: prev[key]?.note ?? '',
        susulan: prev[key]?.susulan ?? false,
        ...patch,
      },
    }));
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;

    // Client-side pre-validation before upload
    const missingPdfTasks = data.eligibility.missingTasks.filter(
      (taskKey) => !pdfFiles[taskKey] && !existingPdfByTask.has(taskKey)
    );
    if (missingPdfTasks.length > 0) {
      setSubmitError(
        `Unggah file PDF untuk tugas berikut terlebih dahulu: ${missingPdfTasks.join(', ')}.`
      );
      return;
    }

    const missingExamComps = data.eligibility.missingScores.filter(
      (c) => c.type === 'ujian'
    );
    for (const comp of missingExamComps) {
      const entry = missingInputs[comp.key];
      const hasScore =
        entry &&
        entry.score.trim() !== '' &&
        !Number.isNaN(Number(entry.score)) &&
        Number(entry.score) >= 0 &&
        Number(entry.score) <= 100;
      if (!hasScore && !entry?.susulan) {
        setSubmitError(
          `Isi nilai ${comp.label} (0–100) atau centang Ujian Susulan.`
        );
        return;
      }
    }

    setSubmitLoading(true);
    setSubmitError(null);

    try {
      const formData = new FormData();
      formData.append('nim', data.student.nim);

      const serializedMissing: Record<
        string,
        { score: number | null; note?: string; susulan?: boolean }
      > = {};
      for (const comp of data.eligibility.missingScores) {
        const entry = missingInputs[comp.key];
        if (!entry) continue;
        const parsedScore =
          entry.score.trim() !== '' ? Number(entry.score.trim()) : null;
        serializedMissing[comp.key] = {
          score: parsedScore !== null && !Number.isNaN(parsedScore) ? parsedScore : null,
          note: entry.note.trim() || undefined,
          susulan: entry.susulan,
        };
      }
      formData.append('missingScores', JSON.stringify(serializedMissing));

      for (const [taskKey, file] of Object.entries(pdfFiles)) {
        if (file) {
          formData.append(`pdf_${taskKey}`, file);
        }
      }

      const res = await fetch('/api/registrations', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();

      if (!res.ok) {
        setSubmitError(json.error || 'Gagal menyimpan pendaftaran.');
        return;
      }

      const updatedPayload: LookupPayload = {
        ...data,
        existingRegistration: json.registration as RegistrationSummaryItem,
      };
      setData(updatedPayload);
      setPdfFiles({});
      setStep('registered');
      setSubmitNotice(
        `Berhasil didaftarkan ke daftar ${data.eligibility.label}.`
      );
      onRegistrationsUpdated(json.registrations);
    } catch {
      setSubmitError('Gagal mengirim data ke server. Coba lagi.');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleCancelRegistration = async () => {
    if (!data) return;
    setSubmitLoading(true);
    setSubmitError(null);
    setSubmitNotice(null);

    try {
      const res = await fetch(
        `/api/registrations?nim=${encodeURIComponent(data.student.nim)}`,
        { method: 'DELETE' }
      );
      const json = await res.json();
      if (!res.ok) {
        setSubmitError(json.error || 'Gagal membatalkan pendaftaran.');
        return;
      }

      setData({ ...data, existingRegistration: null });
      setStep('decide');
      setSubmitNotice('Pendaftaran Anda telah dibatalkan.');
      onRegistrationsUpdated(json.registrations);
    } catch {
      setSubmitError('Gagal menghubungi server.');
    } finally {
      setSubmitLoading(false);
    }
  };

  const kangIlyasUrl = useMemo(
    () =>
      buildKangIlyasWhatsAppUrl(
        kangIlyasWhatsApp,
        data
          ? {
              nama: data.student.nama,
              nim: data.student.nim,
              kategoriLabel: data.eligibility.label,
              missingKeys: data.eligibility.missingScores.map((c) => c.key),
            }
          : null
      ),
    [kangIlyasWhatsApp, data]
  );

  const completedTaskCount = data
    ? TASK_KEYS.length - data.eligibility.missingTasks.length
    : 0;

  return (
    <section className="space-y-8">
      {/* Step 01: Validasi NIM */}
      <div className="bg-white border border-neutral-200 p-6 sm:p-8">
        <div className="flex items-center justify-between border-b border-neutral-200 pb-4 mb-6">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs font-semibold tracking-widest text-[#d92626]">
              01
            </span>
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-950">
              Validasi NIM Mahasiswa
            </h2>
          </div>
          {data && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-950 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Ganti NIM
            </button>
          )}
        </div>

        <form onSubmit={handleLookup} className="space-y-3">
          <label
            htmlFor="nim-input"
            className="block text-sm text-neutral-600"
          >
            Masukkan 7 digit NIM Anda untuk memeriksa huruf mutu, kelengkapan tugas, dan kategori ujian.
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="nim-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={nimInput}
              onChange={(e) => {
                setNimInput(e.target.value);
                if (lookupError) setLookupError(null);
              }}
              placeholder="Contoh: 2612446"
              className="flex-1 bg-[#fafafa] border border-neutral-300 px-4 py-3 font-mono text-base tracking-wider text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-950 focus:bg-white transition-colors"
            />
            <button
              type="submit"
              disabled={lookupLoading}
              className="inline-flex items-center justify-center gap-2 bg-neutral-950 text-white px-6 py-3 text-sm font-medium tracking-wide hover:bg-neutral-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {lookupLoading ? 'Memeriksa...' : 'Validasi'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {lookupError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 border-l-2 border-[#d92626] bg-red-50/60 px-4 py-3 text-sm text-[#b91c1c]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{lookupError}</span>
            </div>
          )}
        </form>
      </div>

      {/* Step 02: Hasil Validasi & Evaluasi */}
      {data && (
        <div className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-neutral-950 pb-4">
            <div>
              <p className="font-mono text-xs text-neutral-500 tracking-wider">
                NIM {data.student.nim}
              </p>
              <h3 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-950 mt-0.5">
                {data.student.nama}
              </h3>
            </div>
            <span
              className={`inline-flex items-center self-start sm:self-auto px-2.5 py-1 font-mono text-xs font-medium uppercase tracking-wider border ${
                data.eligibility.category === 'ineligible'
                  ? 'border-neutral-300 bg-neutral-100 text-neutral-700'
                  : data.eligibility.category === 'remedial'
                  ? 'border-[#d92626] bg-[#d92626] text-white'
                  : 'border-neutral-950 bg-neutral-950 text-white'
              }`}
            >
              {data.eligibility.category === 'ineligible'
                ? 'Nilai Sudah Optimal'
                : data.eligibility.category === 'remedial'
                ? 'Kategori: Remedial'
                : 'Kategori: Perbaikan Nilai'}
            </span>
          </div>

          {/* Swiss Metric Grid */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 border border-neutral-200 divide-y sm:divide-y-0 divide-x divide-neutral-200">
              <div className="p-4">
                <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-600">
                  Nilai Akhir (Awal)
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-950">
                  {data.student.nilaiAkhir.toFixed(2)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-600">
                  Huruf Mutu (Awal)
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950">
                  {data.student.hurufMutu}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-600">
                  Tugas Masuk
                </p>
                <p
                  className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                    data.eligibility.missingTasks.length > 0
                      ? 'text-[#b91c1c]'
                      : 'text-neutral-950'
                  }`}
                >
                  {completedTaskCount}/{TASK_KEYS.length}
                </p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-600">
                  Target Maks.
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950">
                  {data.eligibility.targetGrade ?? '-'}
                </p>
              </div>
            </div>
            <p className="text-xs text-neutral-600">
              Keterangan: Nilai akhir dan huruf mutu di atas merupakan <strong>nilai awal</strong> (tidak berubah oleh penilaian tugas susulan di halaman ini).
            </p>
          </div>

          {/* Compact Task Status Strip (T1-T13) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-neutral-600">
              <span>Rincian Tugas (T1-T13)</span>
              <span>
                Quiz {data.student.quiz.total} · UTS {data.student.uts} · UAS{' '}
                {data.student.uas === null ? 'KOSONG' : data.student.uas}
              </span>
            </div>
            <div className="grid grid-cols-7 sm:grid-cols-13 gap-px bg-neutral-200 border border-neutral-200">
              {TASK_KEYS.map((key) => {
                const score = data.student.tugas[key];
                const isMissing = score <= 0;
                const graded = data.adminGrades?.[key];
                return (
                  <div
                    key={key}
                    title={
                      graded
                        ? `Dinilai admin: ${graded.score}${graded.note ? ` (${graded.note})` : ''}`
                        : `${key}: ${score}`
                    }
                    className={`py-1.5 text-center font-mono ${
                      isMissing
                        ? 'bg-red-50 text-[#b91c1c]'
                        : graded
                        ? 'bg-emerald-50 text-[#14532d]'
                        : 'bg-white text-neutral-900'
                    }`}
                  >
                    <div className="text-[10px] text-neutral-600">{key}</div>
                    <div className="text-xs font-semibold tabular-nums">
                      {score}
                    </div>
                  </div>
                );
              })}
            </div>
            {data.adminGrades && Object.keys(data.adminGrades).length > 0 && (
              <div className="border-l-2 border-[#15803d] bg-emerald-50/60 px-3 py-2 text-xs text-[#14532d] space-y-1">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                  Nilai Tugas Diperbarui Admin
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
                  {Object.values(data.adminGrades).map((g) => (
                    <span key={g.taskKey}>
                      {g.taskKey}: <strong>{g.score}</strong>
                      {g.note ? ` (${g.note})` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {submitNotice && (
            <div className="flex items-start gap-2.5 border-l-2 border-emerald-700 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitNotice}</span>
            </div>
          )}

          {/* CASE A: A / A- Ineligible */}
          {!data.eligibility.eligible && (
            <div className="border border-neutral-950 bg-[#fafafa] p-5 space-y-2">
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-950">
                Tidak Perlu Mengikuti Perbaikan / Remedial
              </p>
              <p className="text-sm leading-relaxed text-neutral-700">
                {data.eligibility.reason}
              </p>
            </div>
          )}

          {/* CASE B: Already Registered */}
          {data.eligibility.eligible &&
            step === 'registered' &&
            data.existingRegistration && (
              <div className="border border-neutral-950 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-5 h-5 bg-neutral-950 text-white">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-950">
                      Terdaftar: {data.eligibility.label}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-neutral-500">
                    Target maks. {data.eligibility.targetGrade} (min. {data.eligibility.minExamScore})
                  </span>
                </div>

                <p className="text-sm text-neutral-600">
                  Data Anda sudah tersimpan di database dan masuk ke daftar peserta{' '}
                  <strong className="text-neutral-950">{data.eligibility.label}</strong>.
                </p>

                {data.existingRegistration.pdfFiles.length > 0 && (
                  <div className="border-t border-neutral-200 pt-3 space-y-1.5">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
                      Berkas PDF Tugas Terunggah
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {data.existingRegistration.pdfFiles.map((file) => (
                        <a
                          key={file.id}
                          href={`/api/pdfs/${file.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 border border-neutral-300 bg-[#fafafa] px-2.5 py-1 text-xs font-mono text-neutral-800 hover:border-neutral-950 transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>
                            {file.taskKey}: {file.fileName}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {Object.keys(data.existingRegistration.missingScoresObject).length >
                  0 && (
                  <div className="border-t border-neutral-200 pt-3 space-y-1.5">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
                      Catatan Nilai Belum Masuk (Tersimpan)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {Object.entries(
                        data.existingRegistration.missingScoresObject
                      ).map(([key, val]) => (
                        <div
                          key={key}
                          className="border border-neutral-200 bg-[#fafafa] px-3 py-2 text-xs font-mono"
                        >
                          <span className="font-semibold text-neutral-950">{key}</span>
                          {val.score !== null && val.score !== undefined && (
                            <span className="ml-2 text-neutral-700">
                              Nilai: {val.score}
                            </span>
                          )}
                          {val.susulan && (
                            <span className="ml-2 text-[#d92626]">[Ujian Susulan]</span>
                          )}
                          {val.note && (
                            <p className="text-neutral-500 mt-0.5 font-sans">
                              {val.note}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-2 border-t border-neutral-200">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitNotice(null);
                      setStep('form');
                    }}
                    className="border border-neutral-950 bg-white px-4 py-2 text-xs font-medium text-neutral-950 hover:bg-neutral-950 hover:text-white transition-colors cursor-pointer"
                  >
                    Perbarui Berkas / Data
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRegistration}
                    disabled={submitLoading}
                    className="inline-flex items-center gap-1.5 border border-neutral-300 px-4 py-2 text-xs font-medium text-neutral-600 hover:border-[#d92626] hover:text-[#d92626] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Batalkan Pendaftaran
                  </button>
                </div>
              </div>
            )}

          {/* CASE C: Eligible - Ask Participation Decision */}
          {data.eligibility.eligible && step === 'decide' && (
            <div className="border-t border-neutral-200 pt-5 space-y-4">
              <p className="text-sm leading-relaxed text-neutral-700">
                {data.eligibility.reason}
              </p>

              <div className="bg-[#fafafa] border border-neutral-200 p-4 space-y-3">
                <p className="text-sm font-semibold text-neutral-950">
                  Apakah Anda ingin mendaftar {data.eligibility.label}?
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitError(null);
                      setSubmitNotice(null);
                      setStep('form');
                    }}
                    className="inline-flex items-center justify-center gap-2 bg-neutral-950 text-white px-5 py-2.5 text-sm font-medium hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Ya, Ikut {data.eligibility.label}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('declined')}
                    className="inline-flex items-center justify-center border border-neutral-300 bg-white text-neutral-700 px-5 py-2.5 text-sm font-medium hover:border-neutral-950 hover:text-neutral-950 transition-colors cursor-pointer"
                  >
                    Tidak Ikut
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* CASE C2: User Declined */}
          {data.eligibility.eligible && step === 'declined' && (
            <div className="border border-neutral-300 bg-[#fafafa] p-5 space-y-3">
              <p className="text-sm text-neutral-700">
                Anda memilih <strong>tidak mengikuti</strong> {data.eligibility.label}.
                Nilai akhir Anda tetap <strong className="font-mono">{data.student.hurufMutu}</strong> ({data.student.nilaiAkhir.toFixed(2)}) dan nama Anda tidak dimasukkan ke daftar peserta.
              </p>
              <button
                type="button"
                onClick={() => setStep('decide')}
                className="text-xs font-medium underline underline-offset-4 text-neutral-700 hover:text-neutral-950 cursor-pointer"
              >
                Ubah pilihan
              </button>
            </div>
          )}

          {/* CASE D: Form Kelengkapan Tugas / Nilai & Submit */}
          {data.eligibility.eligible && step === 'form' && (
            <form onSubmit={handleSubmitRegistration} className="border-t border-neutral-200 pt-5 space-y-5">
              {data.eligibility.allTasksComplete ? (
                <div className="flex items-start gap-2.5 border-l-2 border-emerald-700 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-950">
                  <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                  <div>
                    <p className="font-medium">Seluruh tugas dan penilaian lengkap 100%.</p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Anda dapat langsung mendaftarkan diri ke {data.eligibility.label}.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="border-l-2 border-[#d92626] bg-red-50/50 px-4 py-3 space-y-1">
                    <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#d92626]">
                      Kelengkapan Tugas & Nilai Belum 100%
                    </p>
                    <p className="text-xs leading-relaxed text-neutral-700">
                      Seluruh tugas wajib dilengkapi sebelum ujian dimulai. Unggah berkas <strong>PDF</strong> untuk setiap tugas yang masih bernilai 0, atau isi nilai/keterangan untuk komponen yang belum masuk. Hubungi{' '}
                      <a
                        href={kangIlyasUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Hubungi Kang Ilyas melalui WhatsApp"
                        className="font-semibold text-neutral-950 underline decoration-neutral-950 underline-offset-2 hover:text-[#b91c1c] hover:decoration-[#b91c1c] transition-colors"
                      >
                        {EXAM_SCHEDULE.kontakAdmin}
                      </a>{' '}
                      jika ada kendala penilaian.
                    </p>
                  </div>

                  {/* Missing Tasks PDF Upload + Optional Missing Score Field */}
                  {data.eligibility.missingScores
                    .filter((item) => item.type === 'tugas')
                    .map((item) => {
                      const selectedFile = pdfFiles[item.key];
                      const existingPdf = existingPdfByTask.get(item.key);
                      const entry = missingInputs[item.key] ?? {
                        score: '',
                        note: '',
                        susulan: false,
                      };

                      return (
                        <div
                          key={item.key}
                          className="border border-neutral-200 p-4 space-y-3 bg-[#fafafa]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-neutral-950">
                              {item.label}
                            </span>
                            <span className="font-mono text-[11px] text-[#d92626]">
                              WAJIB PDF
                            </span>
                          </div>

                          <label className="flex items-center justify-between gap-3 border border-dashed border-neutral-400 bg-white px-4 py-3 cursor-pointer hover:border-neutral-950 transition-colors">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Upload className="w-4 h-4 text-neutral-500 shrink-0" />
                              <span className="text-xs text-neutral-700 truncate">
                                {selectedFile
                                  ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                                  : existingPdf
                                  ? `Tersimpan: ${existingPdf.fileName} (klik untuk ganti)`
                                  : `Pilih berkas PDF untuk ${item.key} (maks. 4 MB)`}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-950 shrink-0">
                              Unggah
                            </span>
                            <input
                              type="file"
                              accept="application/pdf,.pdf"
                              className="hidden"
                              onChange={(e) =>
                                handlePdfChange(item.key, e.target.files?.[0] ?? null)
                              }
                            />
                          </label>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[11px] font-mono text-neutral-500 mb-1">
                                Nilai belum masuk (opsional)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.01"
                                value={entry.score}
                                onChange={(e) =>
                                  updateMissingInput(item.key, { score: e.target.value })
                                }
                                placeholder="0–100"
                                className="w-full bg-white border border-neutral-300 px-3 py-2 font-mono text-xs text-neutral-950 focus:outline-none focus:border-neutral-950"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-mono text-neutral-500 mb-1">
                                Keterangan (opsional)
                              </label>
                              <input
                                type="text"
                                value={entry.note}
                                onChange={(e) =>
                                  updateMissingInput(item.key, { note: e.target.value })
                                }
                                placeholder="Misal: Sudah dikumpulkan / susulan via Kang Ilyas"
                                className="w-full bg-white border border-neutral-300 px-3 py-2 text-xs text-neutral-950 focus:outline-none focus:border-neutral-950"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}

                  {/* Missing Exam Scores (UAS / Pra UAS) */}
                  {data.eligibility.missingScores
                    .filter((item) => item.type === 'ujian')
                    .map((item) => {
                      const entry = missingInputs[item.key] ?? {
                        score: '',
                        note: '',
                        susulan: false,
                      };

                      return (
                        <div
                          key={item.key}
                          className="border border-neutral-200 p-4 space-y-3 bg-[#fafafa]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-neutral-950">
                              {item.label}
                            </span>
                            <span className="font-mono text-[11px] text-[#d92626]">
                              WAJIB DIISI
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-mono text-neutral-500 mb-1">
                                Isi Nilai (jika sudah ada tapi belum tercatat)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.01"
                                disabled={entry.susulan}
                                value={entry.score}
                                onChange={(e) =>
                                  updateMissingInput(item.key, { score: e.target.value })
                                }
                                placeholder="0–100"
                                className="w-full bg-white border border-neutral-300 px-3 py-2 font-mono text-xs text-neutral-950 disabled:bg-neutral-100 disabled:text-neutral-400 focus:outline-none focus:border-neutral-950"
                              />
                            </div>
                            <div className="flex items-end">
                              <label className="flex items-center gap-2.5 border border-neutral-300 bg-white px-3 py-2 w-full cursor-pointer hover:border-neutral-950 transition-colors">
                                <input
                                  type="checkbox"
                                  checked={entry.susulan}
                                  onChange={(e) =>
                                    updateMissingInput(item.key, {
                                      susulan: e.target.checked,
                                      score: e.target.checked ? '' : entry.score,
                                    })
                                  }
                                  className="accent-neutral-950 w-4 h-4"
                                />
                                <span className="text-xs text-neutral-800">
                                  Ikut Ujian Susulan {item.key.replace('_', ' ')}
                                </span>
                              </label>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={entry.note}
                            onChange={(e) =>
                              updateMissingInput(item.key, { note: e.target.value })
                            }
                            placeholder="Catatan tambahan (opsional)"
                            className="w-full bg-white border border-neutral-300 px-3 py-2 text-xs text-neutral-950 focus:outline-none focus:border-neutral-950"
                          />
                        </div>
                      );
                    })}
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 border-l-2 border-[#d92626] bg-red-50/60 px-4 py-3 text-sm text-[#b91c1c]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={submitLoading}
                  className="inline-flex items-center justify-center gap-2 bg-neutral-950 text-white px-6 py-3 text-sm font-medium hover:bg-neutral-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {submitLoading
                    ? 'Menyimpan ke Database...'
                    : data.eligibility.allTasksComplete
                    ? `Konfirmasi & Daftar ${data.eligibility.label}`
                    : `Simpan Berkas & Daftar ${data.eligibility.label}`}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStep(data.existingRegistration ? 'registered' : 'decide')
                  }
                  className="border border-neutral-300 bg-white px-4 py-3 text-sm font-medium text-neutral-600 hover:border-neutral-950 hover:text-neutral-950 transition-colors cursor-pointer"
                >
                  Kembali
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
