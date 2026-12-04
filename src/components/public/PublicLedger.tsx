"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/i18n/LanguageProvider";
import type { PublicLedgerEntry } from "@/lib/public-data";
import { formatBDT, formatDateTime, localizeDigits, methodLabel } from "@/lib/format";
import { ThankYouCardModal, type CardData } from "./ThankYouCardModal";

type LedgerData = { items: PublicLedgerEntry[]; nextCursor: string | null; total: number };

const METHOD_STYLE: Record<string, string> = {
  BKASH: "text-[#e2136e] border-[#e2136e]/30 bg-[#e2136e]/5",
  NAGAD: "text-[#d9780f] border-[#f6921e]/40 bg-[#f6921e]/5",
  BANK: "text-brand-800 border-brand-100 bg-brand-50",
  CASH: "text-slate-700 border-slate-300 bg-slate-50",
};

export function PublicLedger({
  initial,
  candidateNameBn,
  candidateNameEn,
  municipalityBn,
  municipalityEn,
  candidatePhotoUrl,
}: {
  initial: LedgerData;
  candidateName: string;
  candidateNameBn: string;
  candidateNameEn: string;
  municipalityBn: string;
  municipalityEn: string;
  candidatePhotoUrl: string | null;
}) {
  const { t, lang } = useLang();
  const [data, setData] = useState<LedgerData>(initial);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [card, setCard] = useState<CardData | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    if (!activeQuery) setData(initial);
  }, [initial, activeQuery]);

  const displayName = useCallback(
    (e: PublicLedgerEntry) =>
      e.isAnonymous ? `${t.anon} #${localizeDigits(e.anonymousSeq ?? "", lang)}` : e.donorName ?? "",
    [t, lang],
  );

  async function fetchLedger(q: string, cursor?: string | null) {
    const id = ++reqId.current;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (cursor) params.set("cursor", cursor);
      const res = await fetch(`/api/ledger?${params}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const json: LedgerData = await res.json();
      if (id !== reqId.current) return;
      setData((prev) => (cursor ? { ...json, items: [...prev.items, ...json.items] } : json));
    } catch {
      // keep current data
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    setActiveQuery(q);
    if (!q) setData(initial);
    else fetchLedger(q);
  }

  function clear() {
    setQuery("");
    setActiveQuery("");
    reqId.current++;
    setData(initial);
  }

  const openCard = (e: PublicLedgerEntry) =>
    setCard({
      displayName: displayName(e),
      candidateNameBn,
      candidateNameEn,
      municipalityBn,
      municipalityEn,
      candidatePhotoUrl,
      verifiedAt: e.verifiedAt,
    });

  return (
    <div className="panel">
      <div className="flex flex-col gap-2.5 border-b border-slate-200 p-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">{t.ledger.title}</h2>
          <p className="text-xs text-slate-500">{t.ledger.subtitle}</p>
        </div>
        <form onSubmit={onSearch} className="flex w-full gap-1.5 sm:w-auto" role="search">
          <div className="relative min-w-0 flex-1 sm:w-72 md:w-80">
            <input
              type="search"
              enterKeyHint="search"
              className="input pr-8"
              placeholder={t.ledger.searchPh}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t.ledger.searchPh}
              maxLength={80}
            />
            {(query || activeQuery) && (
              <button
                type="button"
                onClick={clear}
                className="absolute inset-y-0 right-0 flex w-8 touch-manipulation items-center justify-center text-slate-400 hover:text-slate-700"
                aria-label={t.ledger.clear}
              >
                ✕
              </button>
            )}
          </div>
          <button type="submit" className="btn-primary shrink-0 px-3.5">
            {t.ledger.search}
          </button>
        </form>
      </div>

      {activeQuery && !loading && (
        <div
          className={`border-b px-3 py-2 text-xs sm:text-sm ${
            data.items.length
              ? "border-brand-100 bg-brand-50 text-brand-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
          role="status"
        >
          {data.items.length ? (
            <span className="font-semibold">
              ✓ {t.ledger.found} — {localizeDigits(data.total, lang)}
            </span>
          ) : (
            t.ledger.noMatch
          )}
        </div>
      )}

      {data.items.length === 0 && !activeQuery ? (
        <p className="p-6 text-center text-sm text-slate-500">{t.ledger.empty}</p>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t.ledger.donor}</th>
                  <th className="px-3 py-2 text-right">{t.ledger.amount}</th>
                  <th className="px-3 py-2">{t.ledger.method}</th>
                  <th className="px-3 py-2">{t.ledger.date}</th>
                  <th className="px-3 py-2">{t.ledger.trx}</th>
                  <th className="px-3 py-2 text-right">{t.ledger.card}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className={`px-3 py-2 font-medium ${e.isAnonymous ? "italic text-slate-600" : "text-slate-900"}`}>
                      {displayName(e)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular">
                      {formatBDT(e.amount, lang)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded-sm border px-1.5 py-px text-xs font-semibold ${METHOD_STYLE[e.paymentMethod]}`}>
                        {methodLabel(e.paymentMethod, lang)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600 tabular">
                      {formatDateTime(e.verifiedAt ?? e.createdAt, lang)}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-600">{e.maskedTrxId ?? "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => openCard(e)}
                        className="text-xs font-semibold text-brand-700 hover:underline"
                      >
                        {t.card.button}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile card list */}
          <ul className="divide-y divide-slate-100 md:hidden">
            {data.items.map((e) => (
              <li key={e.id} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={`min-w-0 flex-1 break-words text-sm font-semibold leading-snug ${
                      e.isAnonymous ? "italic text-slate-600" : "text-slate-900"
                    }`}
                  >
                    {displayName(e)}
                  </p>
                  <p className="shrink-0 text-base font-extrabold text-brand-800 tabular">
                    {formatBDT(e.amount, lang)}
                  </p>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className={`rounded-sm border px-1.5 py-px font-semibold ${METHOD_STYLE[e.paymentMethod]}`}>
                      {methodLabel(e.paymentMethod, lang)}
                    </span>
                    {e.maskedTrxId && <span className="font-mono text-slate-700">{e.maskedTrxId}</span>}
                    <span className="tabular">{formatDateTime(e.verifiedAt ?? e.createdAt, lang)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCard(e)}
                    className="inline-flex min-h-8 shrink-0 touch-manipulation items-center gap-1 rounded-sm border border-brand-700/30 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 active:bg-brand-100"
                  >
                    ★ {t.card.button}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {(data.nextCursor || loading) && (
        <div className="border-t border-slate-200 p-2.5 text-center">
          <button
            type="button"
            className="btn-outline w-full sm:w-auto"
            disabled={loading}
            onClick={() => fetchLedger(activeQuery, data.nextCursor)}
          >
            {loading ? t.ledger.loading : t.ledger.loadMore}
          </button>
        </div>
      )}
      {data.items.length > 0 && (
        <p className="border-t border-slate-100 px-3 py-1.5 text-right text-[11px] text-slate-400 tabular">
          {t.ledger.showing} {localizeDigits(data.items.length, lang)} / {localizeDigits(data.total, lang)}
        </p>
      )}

      {card && <ThankYouCardModal data={card} onClose={() => setCard(null)} />}
    </div>
  );
}
