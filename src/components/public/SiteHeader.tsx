"use client";

import Link from "next/link";
import { useLang } from "@/i18n/LanguageProvider";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";

export function SiteHeader() {
  const { t } = useLang();
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-2 px-3 sm:h-11 sm:px-4">
        <Link href="/" className="flex min-w-0 items-center gap-2">
          <span
            className="inline-block h-4 w-4 shrink-0 rounded-full bg-brand-800 ring-2 ring-civic-red/80 ring-offset-1"
            aria-hidden
          />
          <span className="truncate text-sm font-bold tracking-tight text-slate-900">
            {t.header.brand}
          </span>
        </Link>
        <LanguageSwitcher />
      </div>
    </header>
  );
}
