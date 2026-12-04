"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "@/i18n/LanguageProvider";

export function AdminNav({ pendingCount }: { pendingCount: number }) {
  const { t } = useLang();
  const path = usePathname();
  const items = [
    { href: "/admin", label: t.admin.nav.queue, badge: pendingCount },
    { href: "/admin/cash", label: t.admin.nav.cash },
    { href: "/admin/ledger", label: t.admin.nav.ledger },
    { href: "/admin/settings", label: t.admin.nav.settings },
  ];
  return (
    <nav className="sticky top-12 z-20 border-b border-slate-200 bg-white/95 backdrop-blur sm:top-11">
      <div className="no-scrollbar mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 sm:px-3">
        {items.map((i) => {
          const active = path === i.href;
          return (
            <Link
              key={i.href}
              href={i.href}
              className={`flex min-h-11 touch-manipulation items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-semibold sm:min-h-10 sm:px-2.5 sm:text-sm ${
                active ? "border-brand-800 text-brand-800" : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {i.label}
              {!!i.badge && (
                <span className="rounded-sm bg-civic-red px-1.5 py-px text-[11px] font-bold text-white tabular">
                  {i.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
