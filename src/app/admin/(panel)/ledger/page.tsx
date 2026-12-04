import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/auth";
import { formatDateTime, methodLabel } from "@/lib/format";
import { getRecentAuditLogs, verifyAuditChain } from "@/lib/audit";
import { computeReceiptAuthCode } from "@/lib/security";

export default async function AdminLedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireAdminPage();
  const sp = await searchParams;
  const status = sp.status === "REJECTED" ? "REJECTED" : "APPROVED";

  const [rows, agg, auditLogs, chainStatus] = await Promise.all([
    prisma.contribution.findMany({
      where: { status },
      orderBy: { verifiedAt: "desc" },
      take: 300,
      select: {
        id: true,
        paymentMethod: true,
        senderAccount: true,
        trxId: true,
        amount: true,
        donorName: true,
        donorEmail: true,
        isAnonymous: true,
        anonymousSeq: true,
        note: true,
        verifiedAt: true,
        verifiedBy: true,
      },
    }),
    prisma.contribution.aggregate({ where: { status }, _sum: { amount: true }, _count: { _all: true } }),
    getRecentAuditLogs(25),
    verifyAuditChain(),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-slate-900">Ledger</h1>
            <div className="inline-flex overflow-hidden rounded-sm border border-slate-300 text-xs font-semibold">
              <a
                href="/admin/ledger"
                className={`inline-flex min-h-8 items-center px-2.5 py-1 ${
                  status === "APPROVED" ? "bg-slate-900 text-white" : "bg-white text-slate-700"
                }`}
              >
                Approved
              </a>
              <a
                href="/admin/ledger?status=REJECTED"
                className={`inline-flex min-h-8 items-center border-l border-slate-300 px-2.5 py-1 ${
                  status === "REJECTED" ? "bg-slate-900 text-white" : "bg-white text-slate-700"
                }`}
              >
                Rejected
              </a>
            </div>
            <span className="text-xs font-medium text-slate-600 tabular">
              {agg._count._all} records · ৳ {(agg._sum.amount ?? 0).toLocaleString("en-IN")}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:flex">
            <a href="/admin/export?format=csv" className="btn-outline">
              ⬇ CSV
            </a>
            <a href="/admin/export?format=xlsx" className="btn-primary">
              ⬇ Excel (.xlsx)
            </a>
          </div>
        </div>
        <p className="mb-2 text-xs text-slate-500">
          Verified records are protected by PostgreSQL immutability triggers. Exports include all APPROVED contributions.
        </p>

        <div className="panel">
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2.5 py-2">Verified</th>
                  <th className="px-2.5 py-2">Donor</th>
                  <th className="px-2.5 py-2 text-right">Amount</th>
                  <th className="px-2.5 py-2">Method</th>
                  <th className="px-2.5 py-2">Sender</th>
                  <th className="px-2.5 py-2">TrxID</th>
                  <th className="px-2.5 py-2">Email</th>
                  <th className="px-2.5 py-2">By / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">
                      No records.
                    </td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-2.5 py-2 text-xs text-slate-600 tabular">
                      {formatDateTime(r.verifiedAt, "en")}
                    </td>
                    <td className="px-2.5 py-2">
                      {r.donorName}
                      {r.isAnonymous && (
                        <span className="ml-1 rounded-sm bg-slate-200 px-1 text-[10px] font-semibold text-slate-700">
                          Well-Wisher #{r.anonymousSeq ?? "—"}
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold tabular">
                      ৳ {r.amount.toLocaleString("en-IN")}
                    </td>
                    <td className="px-2.5 py-2">{methodLabel(r.paymentMethod, "en")}</td>
                    <td className="px-2.5 py-2 font-mono text-xs">{r.senderAccount ?? "—"}</td>
                    <td className="px-2.5 py-2 font-mono text-xs">{r.trxId ?? "—"}</td>
                    <td className="px-2.5 py-2 text-xs">{r.donorEmail ?? "—"}</td>
                    <td className="px-2.5 py-2 text-xs text-slate-500">
                      {r.verifiedBy}
                      <div className="font-mono text-[10px] text-brand-800">
                        {computeReceiptAuthCode({
                          id: r.id,
                          amount: r.amount,
                          paymentMethod: r.paymentMethod,
                          trxId: r.trxId,
                          verifiedAt: r.verifiedAt,
                        })}
                      </div>
                      {r.note && <div className="text-slate-700">{r.note}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile card list */}
          <ul className="divide-y divide-slate-200 md:hidden">
            {rows.length === 0 && (
              <li className="p-6 text-center text-sm text-slate-500">No records.</li>
            )}
            {rows.map((r) => (
              <li key={r.id} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-bold text-slate-900">
                      {r.donorName}
                      {r.isAnonymous && (
                        <span className="ml-1.5 inline-block rounded-sm bg-slate-200 px-1.5 py-px text-[10px] font-semibold text-slate-700">
                          Well-Wisher #{r.anonymousSeq ?? "—"}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular">
                      {formatDateTime(r.verifiedAt, "en")} · {methodLabel(r.paymentMethod, "en")}
                    </p>
                  </div>
                  <p className="shrink-0 text-base font-extrabold text-slate-900 tabular">
                    ৳ {r.amount.toLocaleString("en-IN")}
                  </p>
                </div>

                {(r.trxId || r.senderAccount) && (
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 rounded-sm bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700">
                    {r.trxId && (
                      <span>
                        <span className="font-sans text-[10px] uppercase text-slate-400">TrxID: </span>
                        <b className="select-all text-slate-900">{r.trxId}</b>
                      </span>
                    )}
                    {r.senderAccount && (
                      <span>
                        <span className="font-sans text-[10px] uppercase text-slate-400">From: </span>
                        <span className="select-all">{r.senderAccount}</span>
                      </span>
                    )}
                  </div>
                )}

                {(r.donorEmail || r.verifiedBy || r.note) && (
                  <div className="mt-1.5 space-y-0.5 text-xs text-slate-500">
                    {r.donorEmail && <p className="break-all">✉ {r.donorEmail}</p>}
                    {r.note && <p className="break-words text-slate-700">Note: {r.note}</p>}
                    {r.verifiedBy && (
                      <p className="text-[11px] text-slate-400">
                        By {r.verifiedBy} ·{" "}
                        <span className="font-mono text-brand-800">
                          {computeReceiptAuthCode({
                            id: r.id,
                            amount: r.amount,
                            paymentMethod: r.paymentMethod,
                            trxId: r.trxId,
                            verifiedAt: r.verifiedAt,
                          })}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Append-Only Security & Financial Audit Log */}
      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Security & Financial Audit Trail (Hash-Chained & Append-Only)
            </h2>
            <p className="text-[11px] text-slate-500">
              Every login, approval, rejection, cash entry, export, and payment-account update is cryptographically chained.
            </p>
          </div>
          {chainStatus.intact ? (
            <span className="rounded-sm border border-brand-100 bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-800">
              ✓ HMAC Chain Intact ({chainStatus.chainedCount} links)
            </span>
          ) : (
            <span className="rounded-sm border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-800">
              ⚠ AUDIT CHAIN TAMPERED (id: {chainStatus.brokenAtId})
            </span>
          )}
        </div>
        {auditLogs.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No audit events recorded yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <li key={log.id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <span className="inline-block rounded-sm bg-slate-900 px-1.5 py-px font-mono text-[10px] font-bold text-white">
                    {log.action}
                  </span>
                  <span className="ml-2 font-medium text-slate-800">{log.actor}</span>
                  {log.ip && <span className="ml-2 font-mono text-[11px] text-slate-400">({log.ip})</span>}
                  {log.details && Object.keys(log.details).length > 0 && (
                    <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">
                      {JSON.stringify(log.details)}
                    </p>
                  )}
                </div>
                <span className="shrink-0 text-[11px] text-slate-500 tabular">
                  {formatDateTime(log.createdAt, "en")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
