import type { Dict, Lang } from "@/i18n";
import type { PublicSettings, PublicStats } from "@/lib/public-data";
import { formatBDT, formatDateTime, formatNumber, localizeDigits } from "@/lib/format";

export function StatsDashboard({
  stats,
  settings,
  lang,
  t,
}: {
  stats: PublicStats;
  settings: PublicSettings;
  lang: Lang;
  t: Dict;
}) {
  const showTarget = settings.showTarget && !!settings.targetAmount && settings.targetAmount > 0;
  const pct = showTarget ? Math.min(100, (stats.total / settings.targetAmount!) * 100) : 0;
  const pctLabel = localizeDigits(pct >= 10 || pct === 0 ? pct.toFixed(0) : pct.toFixed(1), lang);

  return (
    <section className="panel p-3 sm:px-4" aria-label={t.stats.totalFund}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-600 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-600" />
          </span>
          LIVE
        </span>
        <span className="text-[11px] text-slate-500">
          {t.stats.lastUpdated}:{" "}
          <span className="font-medium text-slate-700 tabular">
            {stats.lastUpdated ? formatDateTime(stats.lastUpdated, lang) : t.stats.never}
          </span>
        </span>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-px overflow-hidden rounded-sm border border-slate-200 bg-slate-200 sm:grid-cols-3">
        <div className="bg-white p-3 sm:col-span-2">
          <p className="text-xs font-semibold text-slate-600">{t.stats.totalFund}</p>
          <p className="mt-0.5 break-words text-3xl font-extrabold tracking-tight text-brand-800 tabular sm:text-4xl">
            {formatBDT(stats.total, lang)}
          </p>
        </div>
        <div className="flex items-center justify-between bg-white px-3 py-2.5 sm:block sm:p-3">
          <p className="text-xs font-semibold text-slate-600">{t.stats.contributors}</p>
          <p className="text-2xl font-extrabold tracking-tight text-slate-900 tabular sm:mt-0.5 sm:text-4xl">
            {formatNumber(stats.count, lang)}
          </p>
        </div>
      </div>

      {showTarget && (
        <div className="mt-2.5">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
            <span className="font-semibold text-slate-700">
              {pctLabel}% {t.stats.ofTarget}
            </span>
            <span className="text-slate-500 tabular">
              {t.stats.target}: {formatBDT(settings.targetAmount!, lang)}
            </span>
          </div>
          <div
            className="h-2.5 w-full overflow-hidden rounded-sm bg-slate-200"
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full bg-brand-700 transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
    </section>
  );
}
