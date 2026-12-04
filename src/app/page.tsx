import Link from "next/link";
import { getDict } from "@/i18n";
import { getServerLang } from "@/i18n/server";
import { getPublicLedger, getPublicSettings, getPublicStats } from "@/lib/public-data";
import { createFormToken } from "@/lib/security";
import { SiteHeader } from "@/components/public/SiteHeader";
import { Hero } from "@/components/public/Hero";
import { StatsDashboard } from "@/components/public/StatsDashboard";
import { PaymentCards } from "@/components/public/PaymentCards";
import { ContributionForm } from "@/components/public/ContributionForm";
import { PublicLedger } from "@/components/public/PublicLedger";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const lang = await getServerLang();
  const t = getDict(lang);
  const [settings, stats, ledger] = await Promise.all([
    getPublicSettings(),
    getPublicStats(),
    getPublicLedger({}),
  ]);
  const formToken = createFormToken();

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-3 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-4">
        {/* Top: Election & Candidate Overview */}
        <div className="pt-3">
          <Hero settings={settings} lang={lang} t={t} />
        </div>

        {/* Live Verified Fund Dashboard */}
        <div className="mt-3">
          <StatsDashboard stats={stats} settings={settings} lang={lang} t={t} />
        </div>

        {/* 2-Step Contribution Flow */}
        <section id="contribute" className="mt-3 scroll-mt-14 grid gap-3 md:grid-cols-2">
          <PaymentCards settings={settings} />
          <ContributionForm initialToken={formToken} />
        </section>

        {/* Live Public Ledger */}
        <section id="ledger" className="mt-3 scroll-mt-14">
          <PublicLedger
            initial={ledger}
            candidateName={lang === "bn" ? settings.candidateNameBn : settings.candidateNameEn}
            candidateNameBn={settings.candidateNameBn}
            candidateNameEn={settings.candidateNameEn}
            municipalityBn={settings.municipalityBn}
            municipalityEn={settings.municipalityEn}
            candidatePhotoUrl={settings.candidatePhotoUrl}
          />
        </section>

        <footer className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p className="leading-relaxed">{t.footer.note}</p>
          <Link href="/admin" className="self-start py-1 text-slate-400 hover:text-slate-700 sm:self-auto">
            {t.header.admin}
          </Link>
        </footer>
      </main>
    </>
  );
}
