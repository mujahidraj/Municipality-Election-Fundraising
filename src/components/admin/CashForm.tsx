"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addCashContribution } from "@/app/admin/actions";

const empty = { donorName: "", amount: "", isAnonymous: false, donorEmail: "", note: "" };
const HIGH_VALUE_CASH = 10_000;

function asciiDigits(s: string) {
  return s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
}

export function CashForm() {
  const router = useRouter();
  const [v, setV] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typedAmount, setTypedAmount] = useState("");
  const [password, setPassword] = useState("");

  const amount = Number(v.amount);
  const isHighValue = Number.isSafeInteger(amount) && amount >= HIGH_VALUE_CASH;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!v.donorName.trim() || v.donorName.trim().length < 2) return toast.error("Enter donor name");
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 10_000_000)
      return toast.error("Enter a valid whole-Taka amount");
    setTypedAmount("");
    setPassword("");
    setConfirming(true);
  }

  async function doSave() {
    setBusy(true);
    const res = await addCashContribution({
      ...v,
      amount,
      stepUpPassword: isHighValue ? password : undefined,
    });
    setBusy(false);
    setPassword("");
    if (res.ok) {
      toast.success(res.message ?? "Saved");
      setV(empty);
      setConfirming(false);
      router.refresh();
    } else toast.error(res.error);
  }

  const canSave =
    !busy && Number(typedAmount) === amount && (!isHighValue || password.length > 0);

  return (
    <>
      <form onSubmit={onSubmit} className="panel grid gap-3 p-3 sm:grid-cols-2 sm:gap-2.5">
        <div>
          <label className="label" htmlFor="c-name">
            Donor name *
          </label>
          <input
            id="c-name"
            className="input"
            enterKeyHint="next"
            maxLength={80}
            value={v.donorName}
            onChange={(e) => setV({ ...v, donorName: e.target.value })}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="c-amount">
            Amount (BDT) *
          </label>
          <input
            id="c-amount"
            className="input tabular"
            inputMode="numeric"
            enterKeyHint="next"
            maxLength={8}
            value={v.amount}
            onChange={(e) => setV({ ...v, amount: asciiDigits(e.target.value).replace(/[^\d]/g, "") })}
            required
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="c-email">
            Email (optional — sends receipt)
          </label>
          <input
            id="c-email"
            type="email"
            className="input"
            enterKeyHint="next"
            maxLength={120}
            value={v.donorEmail}
            onChange={(e) => setV({ ...v, donorEmail: e.target.value })}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="c-note">
            Note (internal)
          </label>
          <textarea
            id="c-note"
            rows={2}
            className="input"
            maxLength={500}
            value={v.note}
            onChange={(e) => setV({ ...v, note: e.target.value })}
            placeholder="e.g. Received at ward 5 rally by Rahim"
          />
        </div>
        <label className="flex touch-manipulation cursor-pointer items-center gap-2.5 rounded-sm border border-slate-200 bg-slate-50 p-2.5 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-brand-800 sm:h-4 sm:w-4"
            checked={v.isAnonymous}
            onChange={(e) => setV({ ...v, isAnonymous: e.target.checked })}
          />
          <span>Keep name anonymous in public ledger (আমার নাম গোপন রাখুন)</span>
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className="btn-primary min-h-11 w-full sm:min-h-9 sm:w-auto" disabled={busy}>
            Review cash donation
          </button>
        </div>
      </form>

      {confirming && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/70 sm:items-center sm:p-3"
          onClick={() => !busy && setConfirming(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm cash donation"
        >
          <div
            className="w-full max-w-md rounded-t-md bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="border-b border-slate-200 pb-2 text-sm font-bold text-slate-900">
              Confirm Cash Donation (publishes immediately)
            </h3>
            <div className="mt-3 space-y-1.5 rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-xs text-slate-500">Donor</span>
                <span className="font-semibold">
                  {v.donorName}
                  {v.isAnonymous ? " (anonymous)" : ""}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Amount</span>
                <span className="text-xl font-extrabold text-brand-800 tabular">
                  ৳ {amount.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
            <p className="mt-2.5 rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              Cash entries are <b>permanently locked</b> in the public ledger and cannot be edited or deleted.
            </p>

            <label className="label mt-3" htmlFor="cash-reenter">
              Re-type the exact amount <b>{amount}</b> to confirm
            </label>
            <input
              id="cash-reenter"
              className="input font-mono tabular"
              inputMode="numeric"
              value={typedAmount}
              onChange={(e) => setTypedAmount(asciiDigits(e.target.value).replace(/[^\d]/g, ""))}
            />

            {isHighValue && (
              <>
                <label className="label mt-2.5" htmlFor="cash-pw">
                  High-value (≥ ৳10,000): enter your admin password
                </label>
                <input
                  id="cash-pw"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  maxLength={200}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className="btn-primary min-h-11" disabled={!canSave} onClick={doSave}>
                {busy ? "Saving…" : `Record ৳ ${amount.toLocaleString("en-IN")}`}
              </button>
              <button
                type="button"
                className="btn-outline min-h-11"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
