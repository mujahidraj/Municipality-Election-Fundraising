"use client";

import { useEffect, useRef, useState } from "react";
import { toPng } from "html-to-image";
import { useLang } from "@/i18n/LanguageProvider";
import { formatDateTime } from "@/lib/format";

export type CardData = {
  displayName: string;
  candidateNameBn: string;
  candidateNameEn: string;
  municipalityBn: string;
  municipalityEn: string;
  candidatePhotoUrl: string | null;
  verifiedAt: string | null;
};

const SIZE = 1080;

export function ThankYouCardModal({ data, onClose }: { data: CardData; onClose: () => void }) {
  const { t, lang } = useLang();
  const cardRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.28);
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);

  const candidate = lang === "bn" ? data.candidateNameBn : data.candidateNameEn;
  const municipality = lang === "bn" ? data.municipalityBn : data.municipalityEn;

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setScale(el.clientWidth / SIZE);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  async function renderPngDataUrl() {
    if (!cardRef.current) return null;
    await document.fonts?.ready;
    return toPng(cardRef.current, {
      width: SIZE,
      height: SIZE,
      pixelRatio: 1,
      cacheBust: true,
      style: { transform: "none" },
    });
  }

  function fileSlug() {
    return data.displayName.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "thank-you";
  }

  async function download() {
    setBusy(true);
    try {
      const url = await renderPngDataUrl();
      if (!url) return;
      const a = document.createElement("a");
      a.download = `thank-you-${fileSlug()}.png`;
      a.href = url;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  }

  async function shareCard() {
    setBusy(true);
    try {
      const url = await renderPngDataUrl();
      if (!url) return;
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `thank-you-${fileSlug()}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: t.card.title });
      } else {
        const a = document.createElement("a");
        a.download = file.name;
        a.href = url;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (e) {
      // User cancelled share sheet or error
      console.debug(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/70 sm:items-center sm:p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.card.title}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-md bg-white sm:rounded-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-3 py-2">
          <h3 className="text-sm font-bold text-slate-900">{t.card.title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label={t.card.close}
          >
            ✕
          </button>
        </div>

        <div className="overflow-y-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div
            ref={wrapRef}
            className="relative mx-auto w-full max-w-[360px] overflow-hidden border border-slate-200 sm:max-w-none"
            style={{ height: SIZE * scale }}
          >
            <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: SIZE, height: SIZE }}>
              {/* ===== The card (rendered at 1080×1080) ===== */}
              <div
                ref={cardRef}
                style={{
                  width: SIZE,
                  height: SIZE,
                  background: "#ffffff",
                  fontFamily: "var(--font-bangla), var(--font-inter), sans-serif",
                  position: "relative",
                  display: "flex",
                  flexDirection: "column",
                  color: "#0f172a",
                }}
              >
                <div style={{ height: 28, display: "flex" }}>
                  <div style={{ flex: 3, background: "#0f3d2e" }} />
                  <div style={{ flex: 1, background: "#c8102e" }} />
                </div>
                <div style={{ flex: 1, padding: "72px 88px", display: "flex", flexDirection: "column" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
                    {data.candidatePhotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={data.candidatePhotoUrl}
                        alt=""
                        crossOrigin="anonymous"
                        referrerPolicy="no-referrer"
                        style={{ width: 120, height: 120, objectFit: "cover", border: "4px solid #0f3d2e" }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 120,
                          height: 120,
                          background: "#0f3d2e",
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 56,
                          fontWeight: 700,
                        }}
                      >
                        ★
                      </div>
                    )}
                    <div>
                      <div style={{ fontSize: 40, fontWeight: 700, lineHeight: 1.2 }}>{candidate}</div>
                      <div style={{ fontSize: 28, color: "#475569" }}>{municipality}</div>
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: 96,
                      fontSize: lang === "bn" ? 120 : 112,
                      fontWeight: 800,
                      color: "#0f3d2e",
                      letterSpacing: lang === "bn" ? 0 : 4,
                      lineHeight: 1.1,
                    }}
                  >
                    {t.card.heading}
                  </div>
                  <div
                    style={{
                      marginTop: 28,
                      fontSize: 64,
                      fontWeight: 700,
                      lineHeight: 1.2,
                      wordBreak: "break-word",
                    }}
                  >
                    {data.displayName}
                  </div>
                  <div style={{ marginTop: 32, fontSize: 32, lineHeight: 1.55, color: "#334155", maxWidth: 860 }}>
                    {t.card.message}
                  </div>

                  <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                    <div>
                      <div style={{ fontSize: 26, color: "#64748b" }}>{t.card.from}</div>
                      <div style={{ fontSize: 34, fontWeight: 700 }}>{candidate}</div>
                    </div>
                    <div
                      style={{
                        border: "3px solid #0f3d2e",
                        color: "#0f3d2e",
                        padding: "12px 20px",
                        fontSize: 24,
                        fontWeight: 700,
                        textAlign: "center",
                      }}
                    >
                      ✓ {t.card.verified}
                      {data.verifiedAt && (
                        <div style={{ fontSize: 20, fontWeight: 500, marginTop: 4 }}>
                          {formatDateTime(data.verifiedAt, lang)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ height: 12, background: "#0f3d2e" }} />
              </div>
              {/* ===== /card ===== */}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={download} disabled={busy} className="btn-primary flex-1">
              {busy ? t.card.generating : t.card.download}
            </button>
            {canShare && (
              <button type="button" onClick={shareCard} disabled={busy} className="btn-outline flex-1">
                {t.card.share}
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-outline">
              {t.card.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
