"use client";

import { useLang } from "@/i18n/LanguageProvider";
import type { PublicSettings } from "@/lib/public-data";
import { CopyButton } from "./CopyButton";

function StepBadge({ label }: { label: string }) {
  return (
    <span className="shrink-0 rounded-sm bg-brand-800 px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
      {label}
    </span>
  );
}

export function PaymentCards({ settings }: { settings: PublicSettings }) {
  const { t, lang } = useLang();
  const bankDetails = (lang === "bn" ? settings.bankDetailsBn : settings.bankDetailsEn) ?? "";
  const bankLines = bankDetails
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const mobile = [
    { key: "bkash", label: t.step1.bkash, number: settings.bkashNumber, type: settings.bkashType, color: "#e2136e" },
    { key: "nagad", label: t.step1.nagad, number: settings.nagadNumber, type: settings.nagadType, color: "#f6921e" },
  ];

  return (
    <div className="panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StepBadge label={t.step1.label} />
          <h2 className="text-base font-bold text-slate-900">{t.step1.title}</h2>
        </div>
        {settings.paymentSealVerified && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-brand-100 bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800">
            ✓ {t.step1.sealVerified}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.step1.hint}</p>

      {!settings.paymentSealVerified ? (
        <div
          className="mt-3 rounded-sm border border-amber-300 bg-amber-50 p-3 text-xs font-medium leading-relaxed text-amber-900"
          role="alert"
        >
          ⚠ {t.step1.sealPaused}
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          {mobile.map((m) => (
            <div
              key={m.key}
              className="flex items-center justify-between gap-2.5 rounded-sm border border-slate-200 p-2.5"
              style={{ borderLeft: `3px solid ${m.color}` }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold" style={{ color: m.color }}>
                    {m.label}
                  </span>
                  {m.type && (
                    <span className="rounded-sm bg-slate-100 px-1.5 py-px text-[10px] font-semibold uppercase text-slate-600">
                      {m.type}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 select-all break-all font-mono text-base font-bold tracking-wide text-slate-900 tabular sm:text-lg">
                  {m.number || <span className="text-sm font-normal text-slate-400">{t.step1.notSet}</span>}
                </p>
              </div>
              {m.number && <CopyButton value={m.number.replace(/[\s-]/g, "")} />}
            </div>
          ))}

          <div className="rounded-sm border border-slate-200 p-2.5" style={{ borderLeft: "3px solid #0f3d2e" }}>
            <span className="text-sm font-bold text-brand-800">{t.step1.bank}</span>
            {bankLines.length === 0 ? (
              <p className="text-sm text-slate-400">{t.step1.notSet}</p>
            ) : (
              <dl className="mt-1.5 divide-y divide-slate-100">
                {bankLines.map((line, i) => {
                  const idx = line.indexOf(":");
                  const k = idx > -1 ? line.slice(0, idx).trim() : "";
                  const v = idx > -1 ? line.slice(idx + 1).trim() : line;
                  return (
                    <div key={i} className="flex items-center justify-between gap-2.5 py-1.5">
                      <div className="min-w-0 flex-1 text-sm">
                        {k && <dt className="text-[11px] text-slate-500">{k}</dt>}
                        <dd className="select-all break-words font-medium text-slate-900">{v}</dd>
                      </div>
                      {v && <CopyButton value={v} />}
                    </div>
                  );
                })}
              </dl>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export { StepBadge };
