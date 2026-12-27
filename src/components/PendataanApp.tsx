import React, { useMemo, useState } from "react";
import StudentLookupPanel from "./StudentLookupPanel";
import RekapPanel from "./RekapPanel";
import {
  buildKangIlyasWhatsAppUrl,
  EXAM_SCHEDULE,
  type RegistrationSummaryItem,
  type ValidatedStudentContext,
} from "../lib/rules";

interface PendataanAppProps {
  initialRegistrations: RegistrationSummaryItem[];
  dbMode: "turso" | "local";
  kangIlyasWhatsApp: string;
}

export default function PendataanApp({
  initialRegistrations,
  dbMode,
  kangIlyasWhatsApp,
}: PendataanAppProps) {
  const [registrations, setRegistrations] =
    useState<RegistrationSummaryItem[]>(initialRegistrations);
  const [validatedStudent, setValidatedStudent] =
    useState<ValidatedStudentContext | null>(null);

  const kangIlyasUrl = useMemo(
    () => buildKangIlyasWhatsAppUrl(kangIlyasWhatsApp, validatedStudent),
    [kangIlyasWhatsApp, validatedStudent],
  );

  const handleRegistrationsUpdated = (
    nextRegistrations: RegistrationSummaryItem[],
  ) => {
    setRegistrations(nextRegistrations);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Swiss Header Bar */}
      <header className="bg-white border-b-2 border-neutral-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <div className="lg:col-span-7 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-600">
                <span className="inline-block w-2 h-2 bg-[#d92626]" />
                <span>Pendataan Ujian Semester 1</span>
                <span className="text-neutral-400">/</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-neutral-950 leading-[1.08]">
                Perbaikan Nilai &amp; Remedial
              </h1>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 border border-neutral-200 divide-x divide-neutral-200 bg-[#fafafa]">
              <div className="px-4 py-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
                  Hari / Tanggal
                </p>
                <p className="text-xs sm:text-sm font-semibold text-neutral-950 mt-0.5">
                  {EXAM_SCHEDULE.hariTanggal}
                </p>
              </div>
              <div className="px-4 py-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
                  Waktu Pelaksanaan
                </p>
                <p className="font-mono text-xs sm:text-sm font-semibold text-neutral-950 mt-0.5 tabular-nums">
                  {EXAM_SCHEDULE.waktu}
                </p>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main 12-Column Swiss Grid */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-8">
            <StudentLookupPanel
              kangIlyasWhatsApp={kangIlyasWhatsApp}
              onStudentValidated={setValidatedStudent}
              onRegistrationsUpdated={handleRegistrationsUpdated}
            />

            {/* Compact Swiss Rules Reference */}
            <section className="bg-white border border-neutral-200 p-6 sm:p-8">
              <div className="flex items-center gap-3 border-b border-neutral-200 pb-3 mb-4">
                <span className="font-mono text-xs font-semibold tracking-widest text-[#d92626]">
                  03
                </span>
                <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-950">
                  Ketentuan Ringkas
                </h2>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs leading-relaxed text-neutral-600">
                <div className="space-y-1">
                  <dt className="font-mono font-semibold uppercase tracking-wider text-neutral-950">
                    Kewajiban Tugas
                  </dt>
                  <dd>
                    Seluruh tugas dan penilaian wajib lengkap 100%. Jika ada
                    kekurangan, unggah PDF tugas terkait atau hubungi{" "}
                    <a
                      href={kangIlyasUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={
                        validatedStudent
                          ? `Hubungi Kang Ilyas via WhatsApp dengan perkenalan NIM ${validatedStudent.nim}`
                          : "Hubungi Kang Ilyas via WhatsApp"
                      }
                      title={
                        validatedStudent
                          ? `Buka WhatsApp Kang Ilyas (otomatis sertakan perkenalan ${validatedStudent.nama})`
                          : "Buka WhatsApp Kang Ilyas"
                      }
                      className="font-semibold text-neutral-950 underline decoration-neutral-950 underline-offset-2 hover:text-[#b91c1c] hover:decoration-[#b91c1c] transition-colors"
                    >
                      {EXAM_SCHEDULE.kontakAdmin}
                    </a>
                    .
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="font-mono font-semibold uppercase tracking-wider text-neutral-950">
                    Perbaikan Nilai
                  </dt>
                  <dd>
                    Untuk nilai C s.d. B+. Huruf mutu naik maks. 1 tingkat (mis.
                    B+ ke A- dengan nilai ujian min. 86). Nilai A &amp; A- tidak
                    mengikuti.
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="font-mono font-semibold uppercase tracking-wider text-neutral-950">
                    Remedial
                  </dt>
                  <dd>
                    Untuk nilai D &amp; E. Huruf mutu maksimal yang dapat
                    diperoleh adalah{" "}
                    <strong className="text-neutral-950">C</strong> dengan
                    syarat nilai ujian remedial minimal{" "}
                    <strong className="text-neutral-950">60</strong>.
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-6">
            <RekapPanel registrations={registrations} />
          </div>
        </div>
      </main>
    </div>
  );
}
