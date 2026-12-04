"use client";

import { useState } from "react";
import { useLang } from "@/i18n/LanguageProvider";
import type { Dict } from "@/i18n";
import { StepBadge } from "./PaymentCards";

type Method = "BKASH" | "NAGAD" | "BANK";
type Errors = Partial<Record<string, string>>;

const initial = {
  paymentMethod: "BKASH" as Method,
  senderAccount: "",
  trxId: "",
  amount: "",
  donorName: "",
  donorEmail: "",
  isAnonymous: false,
  website: "",
};

function errText(t: Dict, key?: string) {
  if (!key) return null;
  return (t.errors as Record<string, string>)[key] ?? t.errors.generic;
}

/** Light client-side checks mirroring the server Zod schema */
function validate(v: typeof initial): Errors {
  const e: Errors = {};
  const sender = v.senderAccount.replace(/[\s-]/g, "");
  if (!sender) e.senderAccount = "senderRequired";
  else if (v.paymentMethod !== "BANK" && !/^(\+?88)?01[3-9]\d{8}$/.test(sender)) e.senderAccount = "mobileInvalid";
  else if (v.paymentMethod === "BANK" && !/^[A-Za-z0-9\s.\-/()]{4,40}$/.test(v.senderAccount.trim()))
    e.senderAccount = "senderInvalid";

  const trx = v.trxId.replace(/[\s-]+/g, "").toUpperCase();
  if (trx.length < 6 || trx.length > 32 || !/^[A-Z0-9]+$/.test(trx) || /^([A-Z0-9])\1{5,}$/.test(trx))
    e.trxId = "trxInvalid";

  const amt = Number(v.amount);
  if (!v.amount || !Number.isSafeInteger(amt) || amt < 1) e.amount = "amountInvalid";
  else if (amt > 10_000_000) e.amount = "amountTooLarge";

  const name = v.donorName.trim();
  if (name.length < 2 || /[<>]/.test(name)) e.donorName = "nameRequired";
  if (v.donorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.donorEmail.trim())) e.donorEmail = "emailInvalid";
  return e;
}

/** Convert Bangla digits typed on Bangla keyboards to ASCII */
function asciiDigits(s: string) {
  return s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
}

export function ContributionForm({ initialToken }: { initialToken: string }) {
  const { t } = useLang();
  const [v, setV] = useState(initial);
  const [formToken, setFormToken] = useState(initialToken);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const set = <K extends keyof typeof initial>(k: K, val: (typeof initial)[K]) => {
    setV((p) => ({ ...p, [k]: val }));
    if (errors[k as string]) setErrors((p) => ({ ...p, [k]: undefined }));
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs = validate(v);
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/contributions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...v,
          amount: Number(v.amount),
          formToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setDone(v.trxId.replace(/[\s-]+/g, "").toUpperCase());
        setV(initial);
        return;
      }
      if (data.nextFormToken) setFormToken(data.nextFormToken);
      if (data.fieldErrors) setErrors(data.fieldErrors);
      setFormError(data.error && data.error !== "validation" ? data.error : null);
    } catch {
      setFormError("network");
    } finally {
      setSubmitting(false);
    }
  }

  async function resetForAnother() {
    setDone(null);
    try {
      const r = await fetch("/api/contributions", { cache: "no-store" });
      const j = await r.json();
      if (j.formToken) setFormToken(j.formToken);
    } catch {
      // keep existing token if still within validity window
    }
  }

  if (done) {
    return (
      <div className="panel p-3">
        <div className="flex items-center gap-2">
          <StepBadge label={t.step2.label} />
          <h2 className="text-base font-bold text-slate-900">{t.step2.title}</h2>
        </div>
        <div className="mt-3 border border-brand-100 bg-brand-50 p-3" role="status">
          <p className="flex items-center gap-1.5 text-sm font-bold text-brand-800">
            <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden>
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.7-9.3a1 1 0 00-1.4-1.4L9 10.6 7.7 9.3a1 1 0 00-1.4 1.4l2 2a1 1 0 001.4 0l4-4z"
                clipRule="evenodd"
              />
            </svg>
            {t.step2.successTitle}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700">{t.step2.successBody}</p>
          <p className="mt-2 break-all text-xs text-slate-600">
            {t.step2.successRef}: <span className="font-mono font-semibold text-slate-900">{done}</span>
          </p>
        </div>
        <button type="button" className="btn-outline mt-3 w-full sm:w-auto" onClick={resetForAnother}>
          {t.step2.another}
        </button>
      </div>
    );
  }

  const methods: { value: Method; label: string }[] = [
    { value: "BKASH", label: t.step1.bkash },
    { value: "NAGAD", label: t.step1.nagad },
    { value: "BANK", label: t.step1.bank },
  ];

  return (
    <form onSubmit={onSubmit} noValidate className="panel p-3">
      <div className="flex items-center gap-2">
        <StepBadge label={t.step2.label} />
        <h2 className="text-base font-bold text-slate-900">{t.step2.title}</h2>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.step2.hint}</p>

      <fieldset className="mt-3">
        <legend className="label">{t.step2.method}</legend>
        <div className="grid grid-cols-3 gap-1.5">
          {methods.map((m) => (
            <label
              key={m.value}
              className={`flex min-h-11 touch-manipulation cursor-pointer items-center justify-center rounded-sm border px-1.5 py-2 text-center text-xs font-semibold leading-tight transition-colors sm:min-h-9 sm:px-2 sm:py-1.5 sm:text-sm ${
                v.paymentMethod === m.value
                  ? "border-brand-800 bg-brand-800 text-white"
                  : "border-slate-300 bg-white text-slate-700 active:bg-slate-100 sm:hover:border-slate-400"
              }`}
            >
              <input
                type="radio"
                name="paymentMethod"
                value={m.value}
                checked={v.paymentMethod === m.value}
                onChange={() => set("paymentMethod", m.value)}
                className="sr-only"
              />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-2.5">
        <div>
          <label className="label" htmlFor="senderAccount">
            {t.step2.sender}
          </label>
          <input
            id="senderAccount"
            className="input font-mono"
            inputMode={v.paymentMethod === "BANK" ? "text" : "tel"}
            autoComplete="tel"
            enterKeyHint="next"
            maxLength={40}
            placeholder={v.paymentMethod === "BANK" ? t.step2.senderPhBank : t.step2.senderPhMobile}
            value={v.senderAccount}
            onChange={(e) => set("senderAccount", asciiDigits(e.target.value))}
            aria-invalid={!!errors.senderAccount}
          />
          {errors.senderAccount && <p className="field-error">{errText(t, errors.senderAccount)}</p>}
        </div>
        <div>
          <label className="label" htmlFor="trxId">
            {t.step2.trxId}
          </label>
          <input
            id="trxId"
            className="input font-mono uppercase"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            maxLength={40}
            placeholder={t.step2.trxIdPh}
            value={v.trxId}
            onChange={(e) => set("trxId", e.target.value)}
            aria-invalid={!!errors.trxId}
          />
          {errors.trxId && <p className="field-error">{errText(t, errors.trxId)}</p>}
        </div>
        <div>
          <label className="label" htmlFor="amount">
            {t.step2.amount}
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-slate-500 sm:left-2.5 sm:text-sm">
              ৳
            </span>
            <input
              id="amount"
              className="input pl-7 tabular sm:pl-6"
              inputMode="numeric"
              enterKeyHint="next"
              maxLength={8}
              placeholder={t.step2.amountPh}
              value={v.amount}
              onChange={(e) => set("amount", asciiDigits(e.target.value).replace(/[^\d]/g, ""))}
              aria-invalid={!!errors.amount}
            />
          </div>
          {errors.amount && <p className="field-error">{errText(t, errors.amount)}</p>}
        </div>
        <div>
          <label className="label" htmlFor="donorName">
            {t.step2.name}
          </label>
          <input
            id="donorName"
            className="input"
            autoComplete="name"
            enterKeyHint="next"
            maxLength={80}
            placeholder={t.step2.namePh}
            value={v.donorName}
            onChange={(e) => set("donorName", e.target.value)}
            aria-invalid={!!errors.donorName}
          />
          {errors.donorName && <p className="field-error">{errText(t, errors.donorName)}</p>}
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="donorEmail">
            {t.step2.email}
          </label>
          <input
            id="donorEmail"
            type="email"
            className="input"
            autoComplete="email"
            enterKeyHint="done"
            maxLength={120}
            placeholder={t.step2.emailPh}
            value={v.donorEmail}
            onChange={(e) => set("donorEmail", e.target.value)}
            aria-invalid={!!errors.donorEmail}
          />
          {errors.donorEmail && <p className="field-error">{errText(t, errors.donorEmail)}</p>}
        </div>
      </div>

      {/* Honeypot — hidden from humans */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={v.website} onChange={(e) => set("website", e.target.value)} />
        </label>
      </div>

      <label className="mt-3 flex touch-manipulation cursor-pointer items-start gap-2.5 rounded-sm border border-slate-200 bg-slate-50 p-2.5">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 accent-brand-800 sm:h-4 sm:w-4"
          checked={v.isAnonymous}
          onChange={(e) => set("isAnonymous", e.target.checked)}
        />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-800">{t.step2.anonymous}</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{t.step2.anonymousHint}</span>
        </span>
      </label>

      {formError && (
        <p className="mt-2.5 border border-red-200 bg-red-50 px-2.5 py-2 text-sm text-red-800" role="alert">
          {errText(t, formError)}
        </p>
      )}

      <button
        type="submit"
        className="btn-primary mt-3 min-h-12 w-full text-base sm:min-h-10 sm:text-sm"
        disabled={submitting}
      >
        {submitting ? t.step2.submitting : t.step2.submit}
      </button>
    </form>
  );
}
