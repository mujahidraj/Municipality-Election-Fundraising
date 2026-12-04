import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { getServerLang } from "@/i18n/server";
import { getDict } from "@/i18n";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";
import { prisma } from "@/lib/prisma";
import { signOut } from "../actions";
import { AdminNav } from "@/components/admin/AdminNav";

export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const email = await requireAdminPage();
  const t = getDict(await getServerLang());
  const pendingCount = await prisma.contribution.count({ where: { status: "PENDING" } });

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-2 px-3 sm:h-11">
          <div className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt=""
              width={28}
              height={28}
              className="h-7 w-7 shrink-0 rounded-full border border-emerald-400/60 object-cover"
            />
            <span className="truncate text-sm font-bold">{t.admin.title}</span>
            <span className="hidden truncate text-xs text-slate-400 md:inline">· {email}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LanguageSwitcher dark />
            <Link
              href="/"
              className="inline-flex min-h-8 touch-manipulation items-center rounded-sm border border-slate-700 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white"
            >
              {t.admin.nav.site}
            </Link>
            <form action={signOut}>
              <button
                type="submit"
                className="inline-flex min-h-8 touch-manipulation items-center rounded-sm border border-slate-600 px-2.5 py-1 text-xs font-semibold hover:bg-slate-800 active:bg-slate-700"
              >
                {t.admin.signOut}
              </button>
            </form>
          </div>
        </div>
      </header>
      <AdminNav pendingCount={pendingCount} />
      <main className="mx-auto max-w-6xl px-3 py-3 pb-[max(2rem,env(safe-area-inset-bottom))]">{children}</main>
    </div>
  );
}
