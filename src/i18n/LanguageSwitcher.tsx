"use client";

import { useLang } from "./LanguageProvider";

export function LanguageSwitcher({ dark = false }: { dark?: boolean }) {
  const { lang, setLang } = useLang();
  const base =
    "min-h-8 min-w-10 touch-manipulation px-2.5 py-1 text-xs font-semibold transition-colors";

  if (dark) {
    return (
      <div
        className="inline-flex shrink-0 items-center overflow-hidden rounded-sm border border-slate-600"
        role="group"
        aria-label="Language"
      >
        <button
          type="button"
          onClick={() => setLang("bn")}
          className={`${base} ${lang === "bn" ? "bg-white text-slate-900" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}
          aria-pressed={lang === "bn"}
        >
          বাংলা
        </button>
        <span className="w-px self-stretch bg-slate-600" />
        <button
          type="button"
          onClick={() => setLang("en")}
          className={`${base} ${lang === "en" ? "bg-white text-slate-900" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}
          aria-pressed={lang === "en"}
        >
          EN
        </button>
      </div>
    );
  }

  return (
    <div
      className="inline-flex shrink-0 items-center overflow-hidden rounded-sm border border-slate-300"
      role="group"
      aria-label="Language"
    >
      <button
        type="button"
        onClick={() => setLang("bn")}
        className={`${base} ${lang === "bn" ? "bg-slate-900 text-white" : "bg-white text-slate-700 active:bg-slate-100 sm:hover:bg-slate-100"}`}
        aria-pressed={lang === "bn"}
      >
        বাংলা
      </button>
      <span className="w-px self-stretch bg-slate-300" />
      <button
        type="button"
        onClick={() => setLang("en")}
        className={`${base} ${lang === "en" ? "bg-slate-900 text-white" : "bg-white text-slate-700 active:bg-slate-100 sm:hover:bg-slate-100"}`}
        aria-pressed={lang === "en"}
      >
        EN
      </button>
    </div>
  );
}
