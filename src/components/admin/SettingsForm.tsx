"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateSettings } from "@/app/admin/actions";

type S = {
  candidateNameBn: string;
  candidateNameEn: string;
  designationBn: string;
  designationEn: string;
  municipalityBn: string;
  municipalityEn: string;
  candidatePhotoUrl: string;
  targetAmount: string;
  showTarget: boolean;
  bkashNumber: string;
  bkashType: string;
  nagadNumber: string;
  nagadType: string;
  bankDetailsBn: string;
  bankDetailsEn: string;
};

const ACCOUNT_TYPES = ["Personal", "Merchant", "Agent"];

function asciiDigits(s: string) {
  return s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
}

/** Downscale large smartphone camera photos client-side (max 900px) for fast mobile uploads */
async function compressImage(file: File): Promise<File> {
  if (file.size <= 600 * 1024 && ["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return file;
  }
  const bitmap = await createImageBitmap(file);
  const maxDim = 900;
  const ratio = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * ratio));
  const h = Math.max(1, Math.round(bitmap.height * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const blob: Blob | null = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/jpeg", 0.88),
  );
  if (!blob) return file;
  return new File([blob], "candidate.jpg", { type: "image/jpeg" });
}

export function SettingsForm({ initial }: { initial: S }) {
  const router = useRouter();
  const [v, setV] = useState<S>(initial);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stepUpPassword, setStepUpPassword] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const paymentChanged =
    v.bkashNumber.trim() !== initial.bkashNumber.trim() ||
    v.bkashType !== initial.bkashType ||
    v.nagadNumber.trim() !== initial.nagadNumber.trim() ||
    v.nagadType !== initial.nagadType ||
    v.bankDetailsBn.trim() !== initial.bankDetailsBn.trim() ||
    v.bankDetailsEn.trim() !== initial.bankDetailsEn.trim();

  const set =
    (k: keyof S) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setV((p) => ({ ...p, [k]: e.target.value }));

  async function onPickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;
    if (!raw.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, or WebP)");
      return;
    }

    setUploading(true);
    try {
      const prepared = await compressImage(raw);
      const fd = new FormData();
      fd.append("file", prepared);
      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.url) {
        toast.error(data.error || "Photo upload failed");
        return;
      }
      setV((p) => ({ ...p, candidatePhotoUrl: data.url }));
      toast.success("Candidate photo uploaded & published");
      router.refresh();
    } catch {
      toast.error("Network error while uploading photo");
    } finally {
      setUploading(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (paymentChanged && !stepUpPassword) {
      toast.error("Enter your admin password to change payment accounts");
      return;
    }
    if (
      paymentChanged &&
      !confirm(
        `You are changing where donors send money.\n\nbKash: ${v.bkashNumber || "—"}\nNagad: ${v.nagadNumber || "—"}\n\nConfirm these numbers are correct?`,
      )
    ) {
      return;
    }
    setBusy(true);
    const res = await updateSettings({ ...v, stepUpPassword: paymentChanged ? stepUpPassword : undefined });
    setBusy(false);
    setStepUpPassword("");
    if (res.ok) {
      toast.success(res.message ?? "Saved");
      router.refresh();
    } else toast.error(res.error);
  }

  const pair = ({ label, bn, en }: { label: string; bn: keyof S; en: keyof S }) => (
    <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-2">
      <div>
        <label className="label">{label} — বাংলা</label>
        <input className="input" value={v[bn] as string} onChange={set(bn)} required />
      </div>
      <div>
        <label className="label">{label} — English</label>
        <input className="input" value={v[en] as string} onChange={set(en)} required />
      </div>
    </div>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <section className="panel space-y-3 p-3 sm:space-y-2.5">
        <h2 className="text-sm font-bold text-slate-800">Candidate</h2>

        {/* Supabase Storage Photo Uploader */}
        <div className="rounded-sm border border-slate-200 bg-slate-50 p-3">
          <label className="label mb-2">Candidate photo (Supabase Storage)</label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              {v.candidatePhotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={v.candidatePhotoUrl}
                  alt="Candidate preview"
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 shrink-0 rounded-sm border border-slate-300 bg-white object-cover"
                />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-sm bg-brand-800 text-2xl font-bold text-white">
                  ★
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={onPickPhoto}
                />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={uploading || busy}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? "Uploading…" : v.candidatePhotoUrl ? "Change photo" : "Upload photo"}
                </button>
                {v.candidatePhotoUrl && (
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={uploading || busy}
                    onClick={() => setV((p) => ({ ...p, candidatePhotoUrl: "" }))}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Uploads directly to the Supabase Storage <code>campaign-media</code> bucket (JPG, PNG, or WebP, auto-optimized for mobile).
          </p>
        </div>

        {pair({ label: "Candidate name", bn: "candidateNameBn", en: "candidateNameEn" })}
        {pair({ label: "Designation", bn: "designationBn", en: "designationEn" })}
        {pair({ label: "Municipality", bn: "municipalityBn", en: "municipalityEn" })}
      </section>

      <section className="panel space-y-3 p-3 sm:space-y-2.5">
        <h2 className="text-sm font-bold text-slate-800">Fundraising target</h2>
        <div className="grid items-end gap-2.5 sm:grid-cols-2">
          <div>
            <label className="label">Target amount (BDT)</label>
            <input
              className="input tabular"
              inputMode="numeric"
              value={v.targetAmount}
              onChange={(e) => setV({ ...v, targetAmount: asciiDigits(e.target.value).replace(/[^\d]/g, "") })}
            />
          </div>
          <label className="flex touch-manipulation cursor-pointer items-center gap-2.5 rounded-sm border border-slate-200 bg-slate-50 p-2.5 text-sm sm:border-0 sm:bg-transparent sm:p-0 sm:pb-1.5">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-brand-800 sm:h-4 sm:w-4"
              checked={v.showTarget}
              onChange={(e) => setV({ ...v, showTarget: e.target.checked })}
            />
            <span>Show target progress bar on public site</span>
          </label>
        </div>
      </section>

      <section className="panel space-y-3 p-3 sm:space-y-2.5">
        <h2 className="text-sm font-bold text-slate-800">Payment accounts</h2>
        <div className="grid gap-2.5 sm:grid-cols-4 sm:gap-2">
          <div className="sm:col-span-3">
            <label className="label">bKash number</label>
            <input className="input font-mono" inputMode="tel" value={v.bkashNumber} onChange={set("bkashNumber")} />
          </div>
          <div>
            <label className="label">bKash type</label>
            <select className="input" value={v.bkashType} onChange={set("bkashType")}>
              <option value="">—</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="label">Nagad number</label>
            <input className="input font-mono" inputMode="tel" value={v.nagadNumber} onChange={set("nagadNumber")} />
          </div>
          <div>
            <label className="label">Nagad type</label>
            <select className="input" value={v.nagadType} onChange={set("nagadType")}>
              <option value="">—</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500">
          Bank details: one item per line as <code>Label: Value</code> — each line gets its own Copy button.
        </p>
        <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-2">
          <div>
            <label className="label">Bank details — বাংলা</label>
            <textarea
              rows={5}
              className="input font-mono sm:text-xs"
              value={v.bankDetailsBn}
              onChange={set("bankDetailsBn")}
            />
          </div>
          <div>
            <label className="label">Bank details — English</label>
            <textarea
              rows={5}
              className="input font-mono sm:text-xs"
              value={v.bankDetailsEn}
              onChange={set("bankDetailsEn")}
            />
          </div>
        </div>
        {paymentChanged && (
          <div className="rounded-sm border border-amber-300 bg-amber-50 p-2.5">
            <p className="text-xs font-bold text-amber-900">
              ⚠ Payment accounts changed — password re-authentication required
            </p>
            <p className="mt-0.5 text-[11px] text-amber-800">
              This change is permanently recorded in the audit trail with your email and IP.
            </p>
            <input
              type="password"
              className="input mt-2"
              autoComplete="current-password"
              placeholder="Current admin password"
              maxLength={200}
              value={stepUpPassword}
              onChange={(e) => setStepUpPassword(e.target.value)}
            />
          </div>
        )}
      </section>

      <div className="sticky bottom-0 border-t border-slate-200 bg-[#f4f5f7]/95 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur">
        <button type="submit" className="btn-primary min-h-11 w-full sm:min-h-9 sm:w-auto" disabled={busy || uploading}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </form>
  );
}
