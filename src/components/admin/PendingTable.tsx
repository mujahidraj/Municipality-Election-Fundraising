"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { approveContribution, rejectContribution } from "@/app/admin/actions";
import { formatDateTime, methodLabel } from "@/lib/format";

type Row = {
  id: string;
  paymentMethod: string;
  senderAccount: string | null;
  trxId: string | null;
  amount: number;
  donorName: string;
  donorEmail: string | null;
  isAnonymous: boolean;
  createdAt: string;
};

const HIGH_VALUE_THRESHOLD = 10_000;

const METHOD_BADGE: Record<string, string> = {
  BKASH: "text-[#e2136e] border-[#e2136e]/30 bg-[#e2136e]/5",
  NAGAD: "text-[#d9780f] border-[#f6921e]/40 bg-[#f6921e]/5",
  BANK: "text-brand-800 border-brand-100 bg-brand-50",
  CASH: "text-slate-700 border-slate-300 bg-slate-50",
};

/** Render TrxID with clear spacing & digit-vs-letter color contrast so 0/O and 1/I are never confused */
function ClearTrxId({ trxId }: { trxId: string | null }) {
  if (!trxId) return <span>—</span>;
  return (
    <span className="font-mono tracking-wider">
      {trxId.split("").map((ch, idx) => (
        <span
          key={idx}
          className={/[0-9]/.test(ch) ? "text-brand-800 font-extrabold" : "text-slate-900 font-bold"}
        >
          {ch}
          {(idx + 1) % 4 === 0 && idx < trxId.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

export function PendingTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [confirmRow, setConfirmRow] = useState<Row | null>(null);
  const [smsChecked, setSmsChecked] = useState(false);
  const [typedAmount, setTypedAmount] = useState("");
  const [, startTransition] = useTransition();

  function openApproveModal(row: Row) {
    setConfirmRow(row);
    setSmsChecked(false);
    setTypedAmount("");
  }

  async function confirmApprove() {
    if (!confirmRow) return;
    const row = confirmRow;
    setBusyId(row.id);
    const res = await approveContribution(row.id, row.amount, row.trxId ?? "");
    setBusyId(null);
    setConfirmRow(null);
    if (res.ok) toast.success(res.message ?? "Approved");
    else toast.error(res.error);
    startTransition(() => router.refresh());
  }

  async function doReject(row: Row) {
    if (!confirm(`Reject TrxID ${row.trxId} (৳${row.amount.toLocaleString("en-IN")}) from ${row.donorName}?`))
      return;
    setBusyId(row.id);
    const res = await rejectContribution(row.id);
    setBusyId(null);
    if (res.ok) toast.success(res.message ?? "Rejected");
    else toast.error(res.error);
    startTransition(() => router.refresh());
  }

  async function copyVal(val: string | null, label: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      toast.success(`Copied ${label}`, { description: val });
    } catch {
      // ignore
    }
  }

  const f = filter.trim().toUpperCase();
  const visible = f
    ? rows.filter(
        (r) =>
          r.trxId?.includes(f) ||
          r.senderAccount?.toUpperCase().includes(f) ||
          r.donorName.toUpperCase().includes(f) ||
          String(r.amount) === f,
      )
    : rows;

  if (rows.length === 0) {
    return <div className="panel p-6 text-center text-sm text-slate-500">No pending submissions. 🎉</div>;
  }

  const needsAmountReentry = confirmRow !== null && confirmRow.amount >= HIGH_VALUE_THRESHOLD;
  const canConfirmApprove =
    confirmRow !== null &&
    smsChecked &&
    (!needsAmountReentry || Number(typedAmount) === confirmRow.amount) &&
    busyId === null;

  return (
    <div className="panel">
      <div className="border-b border-slate-200 p-2.5 sm:p-2">
        <input
          type="search"
          enterKeyHint="search"
          className="input sm:w-80"
          placeholder="Filter by TrxID, sender, name or exact amount"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2.5 py-2">Submitted</th>
              <th className="px-2.5 py-2">Method</th>
              <th className="px-2.5 py-2">Sender</th>
              <th className="px-2.5 py-2">TrxID</th>
              <th className="px-2.5 py-2 text-right">Amount</th>
              <th className="px-2.5 py-2">Donor</th>
              <th className="px-2.5 py-2">Email</th>
              <th className="px-2.5 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((r) => (
              <tr key={r.id} className={busyId === r.id ? "opacity-50" : "hover:bg-slate-50"}>
                <td className="whitespace-nowrap px-2.5 py-2 text-xs text-slate-600 tabular">
                  {formatDateTime(r.createdAt, "en")}
                </td>
                <td className="px-2.5 py-2 font-semibold">{methodLabel(r.paymentMethod, "en")}</td>
                <td className="px-2.5 py-2 font-mono text-xs">{r.senderAccount}</td>
                <td className="px-2.5 py-2 text-xs">
                  <ClearTrxId trxId={r.trxId} />
                </td>
                <td className="px-2.5 py-2 text-right font-bold tabular">৳ {r.amount.toLocaleString("en-IN")}</td>
                <td className="px-2.5 py-2">
                  <span className="font-medium">{r.donorName}</span>
                  {r.isAnonymous && (
                    <span className="ml-1 rounded-sm bg-slate-200 px-1 text-[10px] font-semibold uppercase text-slate-700">
                      anon
                    </span>
                  )}
                </td>
                <td className="px-2.5 py-2 text-xs text-slate-600">{r.donorEmail ?? "—"}</td>
                <td className="whitespace-nowrap px-2.5 py-2 text-right">
                  <div className="inline-flex gap-1">
                    <button
                      type="button"
                      className="btn-primary px-2.5 py-1 text-xs"
                      disabled={busyId !== null}
                      onClick={() => openApproveModal(r)}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn-danger px-2.5 py-1 text-xs"
                      disabled={busyId !== null}
                      onClick={() => doReject(r)}
                    >
                      Reject
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile SMS verification cards */}
      <ul className="divide-y divide-slate-200 md:hidden">
        {visible.length === 0 && (
          <li className="p-5 text-center text-sm text-slate-500">No submissions match filter.</li>
        )}
        {visible.map((r) => (
          <li key={r.id} className={`p-3 ${busyId === r.id ? "opacity-50" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded-sm border px-1.5 py-0.5 text-xs font-bold ${
                    METHOD_BADGE[r.paymentMethod] ?? ""
                  }`}
                >
                  {methodLabel(r.paymentMethod, "en")}
                </span>
                <span className="text-[11px] text-slate-500 tabular">{formatDateTime(r.createdAt, "en")}</span>
              </div>
              <span className="text-lg font-extrabold text-slate-900 tabular">
                ৳ {r.amount.toLocaleString("en-IN")}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2 rounded-sm border border-slate-200 bg-slate-50 p-2">
              <button
                type="button"
                onClick={() => copyVal(r.trxId, "TrxID")}
                className="min-w-0 text-left touch-manipulation"
              >
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  TrxID (tap to copy)
                </span>
                <span className="block break-all text-sm">
                  <ClearTrxId trxId={r.trxId} />
                </span>
              </button>
              <button
                type="button"
                onClick={() => copyVal(r.senderAccount, "Sender")}
                className="min-w-0 text-left touch-manipulation"
              >
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Sender
                </span>
                <span className="block break-all font-mono text-sm font-semibold text-slate-800">
                  {r.senderAccount ?? "—"}
                </span>
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs">
              <div className="min-w-0 break-words">
                <span className="font-semibold text-slate-900">{r.donorName}</span>
                {r.isAnonymous && (
                  <span className="ml-1.5 rounded-sm bg-slate-200 px-1.5 py-px text-[10px] font-bold uppercase text-slate-700">
                    Anon
                  </span>
                )}
              </div>
              {r.donorEmail && <span className="break-all text-slate-500">{r.donorEmail}</span>}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-primary min-h-11 w-full"
                disabled={busyId !== null}
                onClick={() => openApproveModal(r)}
              >
                ✓ Verify & Approve
              </button>
              <button
                type="button"
                className="btn-danger min-h-11 w-full"
                disabled={busyId !== null}
                onClick={() => doReject(r)}
              >
                ✕ Reject
              </button>
            </div>
          </li>
        ))}
      </ul>

      {/* Strict Money Verification Confirmation Modal (prevents accidental tap or amount spoofing) */}
      {confirmRow && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/70 sm:items-center sm:p-3"
          onClick={() => busyId === null && setConfirmRow(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Payment Verification"
        >
          <div
            className="w-full max-w-md rounded-t-md bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Confirm Official Payment Match</h3>
              <button
                type="button"
                onClick={() => setConfirmRow(null)}
                disabled={busyId !== null}
                className="inline-flex h-8 w-8 items-center justify-center text-slate-500 hover:text-slate-900"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 space-y-2 rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Amount to publish</span>
                <span className="text-xl font-extrabold text-brand-800 tabular">
                  ৳ {confirmRow.amount.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Method & Sender</span>
                <span className="font-mono text-xs font-bold text-slate-900">
                  {methodLabel(confirmRow.paymentMethod, "en")} · {confirmRow.senderAccount}
                </span>
              </div>
              <div className="border-t border-slate-200 pt-2">
                <span className="block text-[11px] text-slate-500">
                  Transaction ID (digits in green, letters in black)
                </span>
                <div className="mt-0.5 text-base">
                  <ClearTrxId trxId={confirmRow.trxId} />
                </div>
              </div>
            </div>

            <p className="mt-2.5 text-xs text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-sm">
              Approved records are <b>permanently locked</b> in the public ledger and cannot be deleted or edited.
            </p>

            {needsAmountReentry && (
              <div className="mt-2.5">
                <label className="label" htmlFor="reenter-amount">
                  High-value guard (≥ ৳10,000): type exact amount <b>{confirmRow.amount}</b> to confirm
                </label>
                <input
                  id="reenter-amount"
                  className="input font-mono tabular"
                  inputMode="numeric"
                  placeholder={String(confirmRow.amount)}
                  value={typedAmount}
                  onChange={(e) => setTypedAmount(e.target.value.replace(/[^\d]/g, ""))}
                />
              </div>
            )}

            <label className="mt-3 flex touch-manipulation cursor-pointer items-start gap-2.5 rounded-sm border border-slate-200 p-2.5 text-xs">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-brand-800"
                checked={smsChecked}
                onChange={(e) => setSmsChecked(e.target.checked)}
              />
              <span className="font-semibold text-slate-800">
                I verified that the official {methodLabel(confirmRow.paymentMethod, "en")} SMS / statement matches this exact TrxID, sender, and ৳ {confirmRow.amount.toLocaleString("en-IN")}.
              </span>
            </label>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-primary min-h-11"
                disabled={!canConfirmApprove}
                onClick={confirmApprove}
              >
                {busyId ? "Approving…" : `Approve ৳ ${confirmRow.amount.toLocaleString("en-IN")}`}
              </button>
              <button
                type="button"
                className="btn-outline min-h-11"
                disabled={busyId !== null}
                onClick={() => setConfirmRow(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
