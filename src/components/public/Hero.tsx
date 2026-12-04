import type { Dict, Lang } from "@/i18n";
import type { PublicSettings } from "@/lib/public-data";

export function Hero({ settings, lang, t }: { settings: PublicSettings; lang: Lang; t: Dict }) {
  const name = lang === "bn" ? settings.candidateNameBn : settings.candidateNameEn;
  const designation = lang === "bn" ? settings.designationBn : settings.designationEn;
  const municipality = lang === "bn" ? settings.municipalityBn : settings.municipalityEn;
  const initials = settings.candidateNameEn
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(-2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  const facts = [
    { label: t.hero.factElectionLabel, value: t.hero.factElectionValue },
    { label: t.hero.factAreaLabel, value: municipality },
    { label: t.hero.factPostLabel, value: designation },
  ];

  return (
    <section className="panel overflow-hidden" aria-label={t.hero.candidateHeading}>
      {/* Top election banner */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b-2 border-civic-red bg-brand-800 px-3 py-2 text-white sm:px-4">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide sm:text-xs">
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0 text-emerald-300" fill="currentColor" aria-hidden>
            <path
              fillRule="evenodd"
              d="M10 1.5l7 3v5c0 4.4-3 8.1-7 9-4-0.9-7-4.6-7-9v-5l7-3zm3.2 6.3a.75.75 0 00-1.1-1l-3 3.3-1.2-1.2a.75.75 0 10-1 1.1l1.7 1.7c.3.3.8.3 1.1 0l3.5-3.9z"
              clipRule="evenodd"
            />
          </svg>
          <span>{t.hero.badge}</span>
        </span>
        <span className="text-[11px] font-medium text-emerald-100 sm:text-xs">
          {municipality} · {designation}
        </span>
      </div>

      <div className="grid divide-y divide-slate-200 md:grid-cols-12 md:divide-x md:divide-y-0">
        {/* Left: Candidate identity & profile */}
        <div className="p-3 sm:p-4 md:col-span-7">
          <div className="flex items-center gap-3 sm:items-start">
            {settings.candidatePhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={settings.candidatePhotoUrl}
                alt={name}
                referrerPolicy="no-referrer"
                className="h-20 w-20 shrink-0 rounded-sm border border-slate-300 object-cover sm:h-24 sm:w-24"
              />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-sm bg-brand-800 text-2xl font-bold text-white sm:h-24 sm:w-24">
                {initials || "★"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <span className="inline-block rounded-sm border border-brand-100 bg-brand-50 px-1.5 py-0.5 text-[11px] font-bold text-brand-800">
                {designation}
              </span>
              <h1 className="mt-1 break-words text-xl font-extrabold leading-snug text-slate-900 sm:text-2xl">
                {name}
              </h1>
              <p className="text-xs font-medium text-slate-600 sm:text-sm">{municipality}</p>
            </div>
          </div>

          <div className="mt-3">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {t.hero.candidateHeading}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-700 sm:text-sm">
              {t.hero.candidateBio}
            </p>
          </div>
        </div>

        {/* Right: Election details & trust callout */}
        <div className="flex flex-col justify-between gap-3 p-3 sm:p-4 md:col-span-5">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {t.hero.electionHeading}
            </h2>
            <dl className="mt-1.5 grid grid-cols-1 gap-px overflow-hidden rounded-sm border border-slate-200 bg-slate-200 sm:grid-cols-3 md:grid-cols-1">
              {facts.map((f, idx) => (
                <div key={idx} className="flex items-baseline justify-between gap-2 bg-slate-50 px-2.5 py-1.5 sm:block md:flex">
                  <dt className="text-[11px] font-medium text-slate-500">{f.label}</dt>
                  <dd className="break-words text-xs font-bold text-slate-900">{f.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="border-l-2 border-brand-700 bg-brand-50 px-2.5 py-2">
            <p className="text-xs font-bold leading-snug text-brand-800">{t.hero.trustTitle}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-700">{t.hero.trustBody}</p>
          </div>

          {/* Mobile quick-jump bar */}
          <div className="grid grid-cols-2 gap-2 md:hidden">
            <a href="#contribute" className="btn-primary py-2 text-xs">
              {t.header.jumpContribute} ↓
            </a>
            <a href="#ledger" className="btn-outline py-2 text-xs">
              {t.header.jumpVerify} ↓
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
