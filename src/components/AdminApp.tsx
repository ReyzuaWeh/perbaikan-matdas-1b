import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  LogOut,
  Mail,
  RotateCcw,
  Send,
} from "lucide-react";
import { TASK_KEYS, type HurufMutu, type TaskKey } from "../lib/students";
import type { AdminTaskGrade, RegistrationSummaryItem } from "../lib/rules";
import type { GmailConfigStatus, LiveEmailConfig } from "../lib/email";

interface AdminStudentRow {
  nim: string;
  nama: string;
  initialNilaiAkhir: number;
  initialHurufMutu: HurufMutu;
  baseTugas: Record<TaskKey, number>;
  adminGrades: Record<string, AdminTaskGrade>;
  registration: RegistrationSummaryItem | null;
}

interface AdminAppProps {
  initiallyAuthenticated: boolean;
  passwordConfigured: boolean;
  initialGmailNotice: string | null;
  initialGmailError: string | null;
}

type FilterMode = "registered" | "missing" | "all";

interface DraftGrade {
  score: string;
  note: string;
}

function formatOAuthError(code: string | null): string | null {
  if (!code) return null;
  if (code === "missing_client_credentials") {
    return "Isi GMAIL_CLIENT_ID dan GMAIL_CLIENT_SECRET di file .env terlebih dahulu.";
  }
  if (code === "invalid_state") {
    return "Validasi keamanan OAuth2 (state) gagal. Ulangi klik Hubungkan Gmail.";
  }
  if (code === "unauthorized") {
    return "Sesi admin berakhir sebelum koneksi Gmail selesai. Silakan login kembali.";
  }
  if (code === "access_denied") {
    return "Otorisasi Google dibatalkan.";
  }
  return `Koneksi Gmail OAuth2 gagal: ${code}`;
}

export default function AdminApp({
  initiallyAuthenticated,
  passwordConfigured,
  initialGmailNotice,
  initialGmailError,
}: AdminAppProps) {
  const [authenticated, setAuthenticated] = useState(initiallyAuthenticated);
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [students, setStudents] = useState<AdminStudentRow[]>([]);
  const [gmail, setGmail] = useState<GmailConfigStatus | null>(null);
  const [emailConfig, setEmailConfig] = useState<LiveEmailConfig | null>(null);
  const [redirectUri, setRedirectUri] = useState("");

  const [gmailNotice, setGmailNotice] = useState<string | null>(
    initialGmailNotice,
  );
  const [gmailError, setGmailError] = useState<string | null>(
    formatOAuthError(initialGmailError),
  );
  const [testingEmail, setTestingEmail] = useState(false);
  const [disconnectingGmail, setDisconnectingGmail] = useState(false);

  const [filterMode, setFilterMode] = useState<FilterMode>("registered");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedNim, setExpandedNim] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftGrade>>({});
  const [savingNim, setSavingNim] = useState<string | null>(null);
  const [gradeNotice, setGradeNotice] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const fetchAdminData = async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/admin/students", { cache: "no-store" });
      const json = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        setLoadError(json.error || "Gagal memuat data mahasiswa.");
        return;
      }
      const nextStudents = (json.students || []) as AdminStudentRow[];
      setStudents(nextStudents);
      setGmail(json.gmail as GmailConfigStatus);
      setEmailConfig(json.emailConfig as LiveEmailConfig);
      setRedirectUri(String(json.redirectUri || ""));
      if (
        nextStudents.every((s) => !s.registration) &&
        filterMode === "registered"
      ) {
        setFilterMode("missing");
      }
    } catch {
      setLoadError("Gagal menghubungi server.");
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (authenticated) {
      void fetchAdminData();
    }
  }, [authenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setLoginError("Masukkan password admin.");
      return;
    }
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setLoginError(json.error || "Login gagal.");
        return;
      }
      setPassword("");
      setAuthenticated(true);
    } catch {
      setLoginError("Gagal menghubungi server.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      setAuthenticated(false);
      setStudents([]);
      setExpandedNim(null);
    }
  };

  const handleTestSendEmail = async () => {
    setTestingEmail(true);
    setGmailError(null);
    setGmailNotice(null);
    try {
      const res = await fetch("/api/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        setGmailError(json.error || "Gagal mengirim email tes.");
        return;
      }
      setGmailNotice(
        `Email rekap (${json.counts.total} peserta) berhasil dikirim ke ${json.recipient}.`,
      );
      if (json.config) setEmailConfig(json.config as LiveEmailConfig);
    } catch {
      setGmailError("Gagal menghubungi server untuk mengirim email.");
    } finally {
      setTestingEmail(false);
    }
  };

  const handleDisconnectGmail = async () => {
    setDisconnectingGmail(true);
    setGmailError(null);
    setGmailNotice(null);
    try {
      const res = await fetch("/api/admin/gmail/disconnect", {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        setGmailError(json.error || "Gagal memutus koneksi Gmail.");
        return;
      }
      setGmail(json.gmail as GmailConfigStatus);
      setGmailNotice("Koneksi Gmail OAuth2 diputus.");
    } catch {
      setGmailError("Gagal menghubungi server.");
    } finally {
      setDisconnectingGmail(false);
    }
  };

  const openStudentEditor = (student: AdminStudentRow) => {
    setGradeError(null);
    setGradeNotice(null);
    if (expandedNim === student.nim) {
      setExpandedNim(null);
      return;
    }
    const nextDrafts: Record<string, DraftGrade> = {};
    for (const key of TASK_KEYS) {
      const graded = student.adminGrades[key];
      nextDrafts[key] = {
        score: String(graded ? graded.score : student.baseTugas[key]),
        note: graded?.note ?? "",
      };
    }
    setDrafts(nextDrafts);
    setExpandedNim(student.nim);
  };

  const handleSaveGrades = async (
    student: AdminStudentRow,
    e: React.FormEvent,
  ) => {
    e.preventDefault();
    setGradeError(null);
    setGradeNotice(null);

    const changed: Array<{ taskKey: TaskKey; score: number; note: string }> =
      [];
    for (const key of TASK_KEYS) {
      const draft = drafts[key];
      if (!draft) continue;
      const parsed = Number(draft.score.trim());
      if (
        draft.score.trim() === "" ||
        !Number.isFinite(parsed) ||
        parsed < 0 ||
        parsed > 100
      ) {
        setGradeError(`Nilai ${key} harus berupa angka antara 0 dan 100.`);
        return;
      }
      const existingGrade = student.adminGrades[key];
      const baseScore = student.baseTugas[key];
      const trimmedNote = draft.note.trim();
      const scoreChanged = existingGrade
        ? parsed !== existingGrade.score ||
          trimmedNote !== (existingGrade.note ?? "")
        : parsed !== baseScore || trimmedNote.length > 0;
      if (scoreChanged) {
        changed.push({ taskKey: key, score: parsed, note: trimmedNote });
      }
    }

    if (changed.length === 0) {
      setGradeNotice("Tidak ada perubahan nilai tugas untuk disimpan.");
      return;
    }

    setSavingNim(student.nim);
    try {
      const res = await fetch("/api/admin/grades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nim: student.nim, grades: changed }),
      });
      const json = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        setGradeError(json.error || "Gagal menyimpan nilai tugas.");
        return;
      }

      const updatedGrades = json.adminGrades as Record<string, AdminTaskGrade>;
      setStudents((prev) =>
        prev.map((row) =>
          row.nim === student.nim
            ? { ...row, adminGrades: updatedGrades }
            : row,
        ),
      );
      setGradeNotice(
        `Nilai tugas ${changed.map((c) => `${c.taskKey}=${c.score}`).join(", ")} tersimpan untuk ${student.nama}. Huruf mutu awal (${student.initialHurufMutu}) tetap tidak diubah.`,
      );
    } catch {
      setGradeError("Gagal menghubungi server untuk menyimpan nilai.");
    } finally {
      setSavingNim(null);
    }
  };

  const handleResetGrade = async (
    student: AdminStudentRow,
    taskKey: TaskKey,
  ) => {
    setGradeError(null);
    setGradeNotice(null);
    setSavingNim(student.nim);
    try {
      const res = await fetch("/api/admin/grades", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nim: student.nim, taskKey }),
      });
      const json = await res.json();
      if (!res.ok) {
        setGradeError(json.error || `Gagal mereset nilai ${taskKey}.`);
        return;
      }
      const updatedGrades = json.adminGrades as Record<string, AdminTaskGrade>;
      setStudents((prev) =>
        prev.map((row) =>
          row.nim === student.nim
            ? { ...row, adminGrades: updatedGrades }
            : row,
        ),
      );
      setDrafts((prev) => ({
        ...prev,
        [taskKey]: { score: String(student.baseTugas[taskKey]), note: "" },
      }));
      setGradeNotice(
        `Nilai ${taskKey} dikembalikan ke nilai awal (${student.baseTugas[taskKey]}).`,
      );
    } catch {
      setGradeError("Gagal menghubungi server.");
    } finally {
      setSavingNim(null);
    }
  };

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (filterMode === "registered" && !s.registration) return false;
      if (filterMode === "missing") {
        const hasZero = TASK_KEYS.some((k) => {
          const effective = s.adminGrades[k]?.score ?? s.baseTugas[k];
          return effective <= 0;
        });
        const hasPdf = (s.registration?.pdfFiles.length ?? 0) > 0;
        if (!hasZero && !hasPdf) return false;
      }
      if (!q) return true;
      return (
        s.nama.toLowerCase().includes(q) || s.nim.toLowerCase().includes(q)
      );
    });
  }, [students, filterMode, searchQuery]);

  if (!authenticated) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="bg-white border-b-2 border-neutral-950">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-600">
                Pendataan Ujian Semester 1
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
                Login Panel Admin
              </h1>
            </div>
            <a
              href="/"
              className="inline-flex items-center gap-1.5 font-mono text-xs text-neutral-700 hover:text-neutral-950 underline underline-offset-4"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Halaman Pendataan
            </a>
          </div>
        </header>

        <main className="flex-1 max-w-md w-full mx-auto px-4 sm:px-6 py-12">
          <section className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-neutral-200 pb-4">
              <Lock className="w-4 h-4 text-neutral-950" aria-hidden="true" />
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-950">
                Akses Penilaian Tugas
              </h2>
            </div>

            {!passwordConfigured && (
              <div
                role="alert"
                className="flex items-start gap-2.5 border-l-2 border-[#b91c1c] bg-red-50/60 px-4 py-3 text-xs text-[#b91c1c] leading-relaxed"
              >
                <AlertCircle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  Atur{" "}
                  <code className="font-mono font-semibold">
                    ADMIN_PASSWORD
                  </code>{" "}
                  minimal 8 karakter di file{" "}
                  <code className="font-mono font-semibold">.env</code> sebelum
                  login.
                </span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-mono uppercase tracking-wider text-neutral-600 mb-1.5"
                >
                  Password Admin
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  placeholder="Masukkan password admin"
                  className="w-full bg-[#fafafa] border border-neutral-300 px-3.5 py-2.5 text-base sm:text-sm font-mono text-neutral-950 placeholder:text-neutral-500 focus:border-neutral-950 focus:bg-white transition-colors"
                />
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 border-l-2 border-[#b91c1c] bg-red-50/60 px-3.5 py-2.5 text-xs text-[#b91c1c]"
                >
                  <AlertCircle
                    className="w-4 h-4 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loginLoading || !passwordConfigured}
                className="w-full inline-flex items-center justify-center bg-neutral-950 text-white px-5 py-3 min-h-[44px] text-sm font-medium hover:bg-neutral-800 active:bg-neutral-900 disabled:opacity-50 transition-colors"
              >
                {loginLoading ? "Memverifikasi..." : "Masuk ke Panel Admin"}
              </button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-white border-b-2 border-neutral-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-600">
              Panel Admin Terlindungi
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              Penilaian Tugas &amp; Koneksi Gmail
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 border border-neutral-300 bg-white px-3.5 py-2 min-h-[44px] text-xs font-medium text-neutral-800 hover:border-neutral-950 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Halaman Pendataan
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 bg-neutral-950 text-white px-4 py-2 min-h-[44px] text-xs font-medium hover:bg-neutral-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Section 01: Passwordless Gmail OAuth2 Status */}
        <section className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-semibold tracking-widest text-[#d92626]">
                01
              </span>
              <Mail className="w-4 h-4 text-neutral-950" aria-hidden="true" />
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-950">
                Pengiriman Email Gmail
              </h2>
            </div>
            <span
              className={`font-mono text-xs font-semibold ${
                gmail?.configured ? "text-[#15803d]" : "text-[#b91c1c]"
              }`}
            >
              {gmail?.configured ? "Terhubung" : "Belum Terhubung"}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7 space-y-1.5 text-xs text-neutral-700 leading-relaxed">
              <p>Kirim data remedial terkini</p>

              {emailConfig && (
                <p className="font-mono text-[11px] text-neutral-600">
                  Jadwal Otomatis:{" "}
                  {emailConfig.enabled
                    ? `Dikirim pukul ${emailConfig.sendTime} WIB`
                    : `Tidak aktif (${emailConfig.sendTime} WIB)`}{" "}
                  · Tujuan: {emailConfig.recipientEmail || "(belum diisi)"}
                </p>
              )}

              {redirectUri && gmail?.source !== "app_password" && (
                <p className="font-mono text-[11px] text-neutral-600 break-all">
                  Redirect URI OAuth2:{" "}
                  <code className="bg-[#fafafa] border border-neutral-200 px-1.5 py-0.5 text-neutral-950">
                    {redirectUri}
                  </code>
                </p>
              )}
            </div>

            <div className="lg:col-span-5 flex flex-wrap lg:justify-end gap-2">
              {(gmail?.source !== "app_password" ||
                gmail?.hasClientCredentials) && (
                <a
                  href="/api/admin/gmail/auth"
                  className="inline-flex items-center justify-center border border-neutral-950 bg-white px-4 py-2.5 min-h-[44px] text-xs font-semibold text-neutral-950 hover:bg-neutral-950 hover:text-white transition-colors"
                >
                  {gmail?.configured
                    ? "Hubungkan Ulang Gmail"
                    : "Hubungkan Gmail (OAuth2)"}
                </a>
              )}

              <button
                type="button"
                onClick={handleTestSendEmail}
                disabled={testingEmail || !gmail?.configured}
                className="inline-flex items-center justify-center gap-1.5 bg-neutral-950 text-white px-4 py-2.5 min-h-[44px] text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {testingEmail ? "Mengirim..." : "Tes Kirim Rekap"}
              </button>

              {gmail?.source === "oauth_db" && (
                <button
                  type="button"
                  onClick={handleDisconnectGmail}
                  disabled={disconnectingGmail}
                  className="inline-flex items-center justify-center border border-neutral-300 bg-white px-3.5 py-2.5 min-h-[44px] text-xs font-medium text-neutral-700 hover:border-[#b91c1c] hover:text-[#b91c1c] disabled:opacity-50 transition-colors"
                >
                  {disconnectingGmail ? "Memutus..." : "Putuskan"}
                </button>
              )}
            </div>
          </div>

          {gmailNotice && (
            <div
              role="status"
              className="flex items-start gap-2 border-l-2 border-[#15803d] bg-emerald-50/70 px-3.5 py-2.5 text-xs text-[#14532d]"
            >
              <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{gmailNotice}</span>
            </div>
          )}

          {gmailError && (
            <div
              role="alert"
              className="flex items-start gap-2 border-l-2 border-[#b91c1c] bg-red-50/60 px-3.5 py-2.5 text-xs text-[#b91c1c]"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{gmailError}</span>
            </div>
          )}
        </section>

        {/* Section 02: Student Task Grading */}
        <section className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-semibold tracking-widest text-[#d92626]">
                02
              </span>
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-950">
                Penilaian Tugas Mahasiswa (T1 s.d. T13)
              </h2>
            </div>
            <span className="font-mono text-xs text-neutral-600 tabular-nums">
              MENAMPILKAN {filteredStudents.length} DARI {students.length}
            </span>
          </div>

          <p className="text-xs text-neutral-600 leading-relaxed">
            Penilaian tugas di bawah melengkapi atau memperbarui nilai komponen{" "}
            <strong>T1 s.d. T13</strong>. Huruf mutu dan nilai akhir yang
            ditampilkan tetap merupakan <strong>nilai awal</strong>.
          </p>

          {/* Filter & Search Bar */}
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Filter mahasiswa"
            >
              {(
                [
                  ["registered", "Pendaftar Ujian"],
                  ["missing", "Ada Tugas Kosong / PDF"],
                  ["all", `Semua Mahasiswa (${students.length})`],
                ] as Array<[FilterMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFilterMode(mode)}
                  aria-pressed={filterMode === mode}
                  className={`px-3.5 py-2 min-h-[44px] text-xs font-medium border transition-colors ${
                    filterMode === mode
                      ? "border-neutral-950 bg-neutral-950 text-white"
                      : "border-neutral-300 bg-white text-neutral-700 hover:border-neutral-950"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="w-full md:w-72">
              <label htmlFor="admin-student-search" className="sr-only">
                Cari nama atau NIM mahasiswa
              </label>
              <input
                id="admin-student-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau NIM..."
                className="w-full bg-[#fafafa] border border-neutral-300 px-3.5 py-2.5 text-base sm:text-xs font-mono text-neutral-950 placeholder:text-neutral-500 focus:border-neutral-950 focus:bg-white transition-colors"
              />
            </div>
          </div>

          {loadingData && (
            <p className="font-mono text-xs text-neutral-600 py-6">
              Memuat data mahasiswa...
            </p>
          )}

          {loadError && (
            <div
              role="alert"
              className="flex items-start gap-2 border-l-2 border-[#b91c1c] bg-red-50/60 px-4 py-3 text-xs text-[#b91c1c]"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{loadError}</span>
            </div>
          )}

          {!loadingData && !loadError && filteredStudents.length === 0 && (
            <div className="border border-neutral-200 bg-[#fafafa] px-4 py-6 text-xs text-neutral-600">
              Tidak ada mahasiswa yang cocok dengan filter saat ini. Pilih
              filter <strong>Semua Mahasiswa</strong> atau ubah kata kunci
              pencarian.
            </div>
          )}

          {!loadingData && filteredStudents.length > 0 && (
            <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
              {filteredStudents.map((student) => {
                const isExpanded = expandedNim === student.nim;
                const gradedCount = Object.keys(student.adminGrades).length;
                const completedCount = TASK_KEYS.filter(
                  (k) =>
                    (student.adminGrades[k]?.score ?? student.baseTugas[k]) > 0,
                ).length;
                const pdfCount = student.registration?.pdfFiles.length ?? 0;

                return (
                  <div key={student.nim} className="py-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-neutral-600 tabular-nums">
                            {student.nim}
                          </span>
                          <span className="text-sm font-semibold text-neutral-950">
                            {student.nama}
                          </span>
                          {student.registration && (
                            <span
                              className={`px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white ${
                                student.registration.kategori === "remedial"
                                  ? "bg-[#b91c1c]"
                                  : "bg-neutral-950"
                              }`}
                            >
                              {student.registration.kategori === "remedial"
                                ? "Remedial"
                                : "Perbaikan"}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-neutral-600 tabular-nums">
                          <span>
                            Nilai awal: {student.initialHurufMutu} (
                            {student.initialNilaiAkhir.toFixed(2)})
                          </span>
                          <span>
                            Tugas masuk: {completedCount}/{TASK_KEYS.length}
                          </span>
                          {pdfCount > 0 && (
                            <span>PDF terunggah: {pdfCount}</span>
                          )}
                          {gradedCount > 0 && (
                            <span className="text-[#15803d] font-semibold">
                              Dinilai admin: {gradedCount} tugas
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openStudentEditor(student)}
                        aria-expanded={isExpanded}
                        className="inline-flex items-center justify-center gap-1.5 border border-neutral-950 bg-white px-4 py-2 min-h-[44px] text-xs font-semibold text-neutral-950 hover:bg-neutral-950 hover:text-white transition-colors shrink-0"
                      >
                        <span>
                          {isExpanded ? "Tutup Penilaian" : "Nilai Tugas"}
                        </span>
                        {isExpanded ? (
                          <ChevronUp
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </div>

                    {isExpanded && (
                      <form
                        onSubmit={(e) => handleSaveGrades(student, e)}
                        className="border-t border-neutral-200 pt-4 space-y-4 bg-[#fafafa] p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-700">
                          <span>
                            <strong>Nilai Awal:</strong>{" "}
                            {student.initialHurufMutu} (
                            {student.initialNilaiAkhir.toFixed(2)}) · tidak
                            diubah oleh penilaian tugas.
                          </span>
                          {student.registration &&
                            student.registration.pdfFiles.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {student.registration.pdfFiles.map((pdf) => (
                                  <a
                                    key={pdf.id}
                                    href={`/api/pdfs/${pdf.id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 border border-neutral-950 bg-white px-2.5 py-1.5 font-mono text-xs text-neutral-950 hover:bg-neutral-950 hover:text-white transition-colors"
                                  >
                                    <FileText
                                      className="w-3.5 h-3.5"
                                      aria-hidden="true"
                                    />
                                    Buka PDF {pdf.taskKey}
                                  </a>
                                ))}
                              </div>
                            )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {TASK_KEYS.map((taskKey) => {
                            const baseScore = student.baseTugas[taskKey];
                            const graded = student.adminGrades[taskKey];
                            const draft = drafts[taskKey] ?? {
                              score: String(graded ? graded.score : baseScore),
                              note: graded?.note ?? "",
                            };
                            const hasPdf = student.registration?.pdfFiles.some(
                              (f) => f.taskKey === taskKey,
                            );

                            return (
                              <div
                                key={taskKey}
                                className={`border p-3 bg-white space-y-2 ${
                                  graded
                                    ? "border-[#15803d]"
                                    : baseScore <= 0
                                      ? "border-[#b91c1c]"
                                      : "border-neutral-200"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`grade-${student.nim}-${taskKey}`}
                                    className="font-mono text-xs font-semibold text-neutral-950"
                                  >
                                    {taskKey}
                                    {hasPdf ? " (Ada PDF)" : ""}
                                  </label>
                                  <span className="font-mono text-[11px] text-neutral-600 tabular-nums">
                                    Awal: {baseScore}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2">
                                  <input
                                    id={`grade-${student.nim}-${taskKey}`}
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.01"
                                    value={draft.score}
                                    onChange={(e) =>
                                      setDrafts((prev) => ({
                                        ...prev,
                                        [taskKey]: {
                                          ...draft,
                                          score: e.target.value,
                                        },
                                      }))
                                    }
                                    className="w-full bg-[#fafafa] border border-neutral-300 px-2.5 py-2 text-base sm:text-xs font-mono text-neutral-950 tabular-nums focus:border-neutral-950 focus:bg-white"
                                  />
                                  {graded && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleResetGrade(student, taskKey)
                                      }
                                      disabled={savingNim === student.nim}
                                      title={`Kembalikan ${taskKey} ke nilai awal (${baseScore})`}
                                      aria-label={`Reset nilai ${taskKey}`}
                                      className="inline-flex items-center justify-center border border-neutral-300 bg-white px-2.5 py-2 min-h-[36px] text-neutral-700 hover:border-[#b91c1c] hover:text-[#b91c1c] transition-colors"
                                    >
                                      <RotateCcw
                                        className="w-3.5 h-3.5"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  )}
                                </div>

                                <div>
                                  <label
                                    htmlFor={`note-${student.nim}-${taskKey}`}
                                    className="sr-only"
                                  >
                                    Catatan {taskKey}
                                  </label>
                                  <input
                                    id={`note-${student.nim}-${taskKey}`}
                                    type="text"
                                    value={draft.note}
                                    onChange={(e) =>
                                      setDrafts((prev) => ({
                                        ...prev,
                                        [taskKey]: {
                                          ...draft,
                                          note: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder="Catatan penilaian (opsional)"
                                    className="w-full bg-white border border-neutral-200 px-2.5 py-1.5 text-base sm:text-xs text-neutral-800 placeholder:text-neutral-500 focus:border-neutral-950"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {gradeError && (
                          <div
                            role="alert"
                            className="flex items-start gap-2 border-l-2 border-[#b91c1c] bg-red-50/60 px-3.5 py-2.5 text-xs text-[#b91c1c]"
                          >
                            <AlertCircle
                              className="w-4 h-4 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{gradeError}</span>
                          </div>
                        )}

                        {gradeNotice && (
                          <div
                            role="status"
                            className="flex items-start gap-2 border-l-2 border-[#15803d] bg-emerald-50/70 px-3.5 py-2.5 text-xs text-[#14532d]"
                          >
                            <Check
                              className="w-4 h-4 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{gradeNotice}</span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="submit"
                            disabled={savingNim === student.nim}
                            className="inline-flex items-center justify-center bg-neutral-950 text-white px-5 py-2.5 min-h-[44px] text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                          >
                            {savingNim === student.nim
                              ? "Menyimpan..."
                              : "Simpan Nilai Tugas"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedNim(null)}
                            className="border border-neutral-300 bg-white px-4 py-2.5 min-h-[44px] text-xs font-medium text-neutral-700 hover:border-neutral-950 transition-colors"
                          >
                            Tutup
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
