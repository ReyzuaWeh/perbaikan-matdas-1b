import React from 'react';
import { FileText } from 'lucide-react';
import type { RegistrationSummaryItem } from '../lib/rules';

interface RekapPanelProps {
  registrations: RegistrationSummaryItem[];
}

export default function RekapPanel({ registrations }: RekapPanelProps) {
  const perbaikan = registrations.filter((r) => r.kategori === 'perbaikan');
  const remedial = registrations.filter((r) => r.kategori === 'remedial');

  const renderGroup = (
    title: string,
    items: RegistrationSummaryItem[],
    accentClass: string
  ) => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between border-b border-neutral-200 pb-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-950">
          {title}
        </h3>
        <span className={`font-mono text-xs font-semibold tabular-nums ${accentClass}`}>
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="font-mono text-xs text-neutral-600 py-2">
          Belum ada peserta terdaftar.
        </p>
      ) : (
        <ol className="divide-y divide-neutral-200 border-b border-neutral-200">
          {items.map((item, idx) => {
            const missingKeys = Object.entries(item.missingScoresObject || {});
            const gradedEntries = Object.values(item.adminGrades || {});
            return (
              <li key={item.nim} className="py-2.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="font-mono text-xs text-neutral-600 tabular-nums w-5 shrink-0 pt-0.5">
                    {idx + 1}.
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-950 truncate">
                      {item.nama}
                    </p>
                    <p className="font-mono text-[11px] text-neutral-600 tabular-nums">
                      {item.nim} · Nilai awal: {item.hurufMutu} ({item.nilaiAkhir.toFixed(2)})
                    </p>
                    {(item.pdfFiles.length > 0 ||
                      missingKeys.length > 0 ||
                      gradedEntries.length > 0) && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {item.pdfFiles.map((pdf) => (
                          <a
                            key={pdf.id}
                            href={`/api/pdfs/${pdf.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 border border-neutral-300 bg-[#fafafa] px-1.5 py-0.5 font-mono text-[10px] text-neutral-800 hover:border-neutral-950"
                            title={pdf.fileName}
                          >
                            <FileText className="w-2.5 h-2.5" aria-hidden="true" />
                            {pdf.taskKey}
                          </a>
                        ))}
                        {gradedEntries.map((grade) => (
                          <span
                            key={`grade-${grade.taskKey}`}
                            className="inline-flex items-center border border-[#15803d] bg-emerald-50/70 px-1.5 py-0.5 font-mono text-[10px] text-[#14532d]"
                            title={grade.note || `Dinilai admin: ${grade.score}`}
                          >
                            {grade.taskKey}: {grade.score} (Dinilai)
                          </span>
                        ))}
                        {missingKeys.map(([key, val]) => {
                          if (!val.susulan && (val.score === null || val.score === undefined)) {
                            return null;
                          }
                          return (
                            <span
                              key={key}
                              className="inline-flex items-center border border-neutral-200 bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-700"
                            >
                              {key}: {val.susulan ? 'Susulan' : val.score}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );

  return (
    <aside className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-6">
      <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-semibold tracking-widest text-[#d92626]">
            02
          </span>
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-950">
            Rekap Peserta
          </h2>
        </div>
        <span className="font-mono text-xs text-neutral-600 tabular-nums">
          TOTAL {registrations.length}
        </span>
      </div>

      <div className="space-y-6">
        {renderGroup('Peserta Ujian Perbaikan Nilai', perbaikan, 'text-neutral-950')}
        {renderGroup('Peserta Ujian Remedial', remedial, 'text-[#b91c1c]')}
      </div>
    </aside>
  );
}
