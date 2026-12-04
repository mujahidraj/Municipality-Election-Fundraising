"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLang } from "@/i18n/LanguageProvider";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";

function LoginForm() {
  const { t } = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") === "unauthorized" ? t.admin.notAuthorized : null,
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (data.error === "rateLimited") setError(t.errors.rateLimited);
        else if (data.error === "notAuthorized") setError(t.admin.notAuthorized);
        else setError(t.admin.invalidLogin);
        setBusy(false);
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError(t.errors.network);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="panel w-full max-w-sm p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 rounded-full border border-brand-800 object-cover"
          />
          <h1 className="text-base font-bold text-slate-900">{t.admin.login}</h1>
        </div>
        <LanguageSwitcher />
      </div>
      <label className="label" htmlFor="email">
        {t.admin.email}
      </label>
      <input
        id="email"
        type="email"
        className="input"
        autoComplete="username"
        enterKeyHint="next"
        maxLength={120}
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <label className="label mt-3" htmlFor="password">
        {t.admin.password}
      </label>
      <input
        id="password"
        type="password"
        className="input"
        autoComplete="current-password"
        enterKeyHint="go"
        maxLength={200}
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && (
        <p className="mt-2.5 border border-red-200 bg-red-50 px-2.5 py-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn-primary mt-3.5 min-h-11 w-full sm:min-h-9" disabled={busy}>
        {busy ? t.admin.signingIn : t.admin.signIn}
      </button>
      <div className="mt-3 text-center">
        <Link href="/" className="text-xs text-slate-500 hover:text-slate-800">
          ← {t.admin.nav.site}
        </Link>
      </div>
    </form>
  );
}

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center p-3 sm:p-4">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
