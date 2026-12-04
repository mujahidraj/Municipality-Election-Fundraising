"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useLang } from "@/i18n/LanguageProvider";

export function CopyButton({ value, className = "" }: { value: string; className?: string }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast.success(t.step1.copied, { description: value });
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex min-h-9 shrink-0 touch-manipulation items-center gap-1 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors active:scale-[0.98] sm:min-h-8 sm:px-2.5 sm:py-1 ${
        copied
          ? "border-brand-700 bg-brand-50 text-brand-800"
          : "border-slate-300 bg-white text-slate-700 hover:border-brand-700 hover:text-brand-800 active:bg-slate-100"
      } ${className}`}
      aria-label={`${t.step1.copy} ${value}`}
    >
      {copied ? (
        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
          <path
            fillRule="evenodd"
            d="M16.7 5.3a1 1 0 010 1.4l-8 8a1 1 0 01-1.4 0l-4-4a1 1 0 011.4-1.4L8 12.6l7.3-7.3a1 1 0 011.4 0z"
            clipRule="evenodd"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 20 20"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden
        >
          <rect x="7" y="7" width="10" height="10" rx="1" />
          <path d="M13 7V4a1 1 0 00-1-1H4a1 1 0 00-1 1v8a1 1 0 001 1h3" />
        </svg>
      )}
      {t.step1.copy}
    </button>
  );
}
