import "server-only";
import { Resend } from "resend";
import { formatBDT, formatDateTime, methodLabel } from "./format";
import { maskTrxId } from "./mask";
import { computeReceiptAuthCode } from "./security";

type ReceiptInput = {
  id: string;
  to: string;
  donorName: string;
  isAnonymous: boolean;
  anonymousSeq: number | null;
  amount: number;
  paymentMethod: string;
  trxId: string | null;
  verifiedAt: Date;
  candidateNameBn: string;
  candidateNameEn: string;
  municipalityBn: string;
  municipalityEn: string;
};

function esc(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

/** Strip CR/LF & control chars to prevent email header injection */
function cleanHeader(s: string) {
  return s.replace(/[\r\n\u0000-\u001F\u007F]+/g, " ").trim();
}

export async function sendReceiptEmail(r: ReceiptInput): Promise<{ sent: boolean; reason?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.info(`[receipt] RESEND_API_KEY not set — skipped receipt for ${r.id}`);
    return { sent: false, reason: "no_api_key" };
  }
  const safeTo = cleanHeader(r.to);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeTo)) {
    return { sent: false, reason: "invalid_recipient" };
  }

  const resend = new Resend(key);
  const from = cleanHeader(process.env.RESEND_FROM_EMAIL || "Campaign Receipts <onboarding@resend.dev>");
  const rawSite = process.env.NEXT_PUBLIC_SITE_URL || "";
  let safeSite = "";
  try {
    if (rawSite) {
      const u = new URL(rawSite);
      if (u.protocol === "https:" || u.protocol === "http:") safeSite = u.origin;
    }
  } catch {
    safeSite = "";
  }

  const receiptNo = r.id.slice(-10).toUpperCase();
  const authCode = computeReceiptAuthCode({
    id: r.id,
    amount: r.amount,
    paymentMethod: r.paymentMethod,
    trxId: r.trxId,
    verifiedAt: r.verifiedAt,
  });
  const publicAlias = r.isAnonymous
    ? `শুভাকাঙ্ক্ষী / Well-Wisher #${r.anonymousSeq ?? ""}`
    : r.donorName;

  const row = (bn: string, en: string, val: string) =>
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#475569;font-size:13px">${bn} / ${en}</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#0f172a;text-align:right">${esc(val)}</td></tr>`;

  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,'Hind Siliguri',sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #cbd5e1">
<tr><td style="background:#0f3d2e;color:#fff;padding:16px 20px">
<div style="font-size:12px;letter-spacing:1px;opacity:.85">OFFICIAL DONATION RECEIPT · অনুদানের অফিসিয়াল রসিদ</div>
<div style="font-size:18px;font-weight:700;margin-top:4px">${esc(r.candidateNameEn)} · ${esc(r.candidateNameBn)}</div>
<div style="font-size:12px;opacity:.85">${esc(r.municipalityEn)} · ${esc(r.municipalityBn)}</div>
</td></tr>
<tr><td style="padding:20px">
<p style="margin:0 0 6px;font-size:15px;color:#0f172a">প্রিয় ${esc(r.donorName)},</p>
<p style="margin:0 0 12px;font-size:13px;color:#334155;line-height:1.6">আপনার অনুদান আমাদের টিম যাচাই করেছে এবং পাবলিক লেজারে অফিসিয়ালি রেকর্ড করা হয়েছে। আন্তরিক ধন্যবাদ।</p>
<p style="margin:0 0 6px;font-size:15px;color:#0f172a">Dear ${esc(r.donorName)},</p>
<p style="margin:0 0 16px;font-size:13px;color:#334155;line-height:1.6">Your contribution has been verified by our team and is now officially recorded in the public ledger. Thank you for your support.</p>
<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0">
${row("রসিদ নং", "Receipt No", receiptNo)}
${row("যাচাই কোড (HMAC)", "Auth Code", authCode)}
${row("পরিমাণ", "Amount", formatBDT(r.amount, "en"))}
${row("মাধ্যম", "Method", methodLabel(r.paymentMethod, "en"))}
${r.trxId ? row("ট্রানজেকশন আইডি", "TrxID", maskTrxId(r.trxId) ?? "") : ""}
${row("যাচাইয়ের সময়", "Verified at", formatDateTime(r.verifiedAt, "en"))}
${row("লেজারে প্রদর্শিত নাম", "Ledger display name", publicAlias)}
</table>
${safeSite ? `<p style="margin:16px 0 0;font-size:12px;color:#475569">যাচাই করুন / Verify: <a href="${esc(safeSite)}/#ledger" style="color:#0f3d2e">${esc(safeSite)}</a></p>` : ""}
</td></tr>
<tr><td style="padding:12px 20px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b">This is an automated receipt for a manually verified contribution. · এটি একটি স্বয়ংক্রিয় রসিদ।</td></tr>
</table></td></tr></table></body></html>`;

  try {
    const { error } = await resend.emails.send({
      from,
      to: safeTo,
      subject: cleanHeader(`অনুদানের রসিদ / Donation Receipt — ${formatBDT(r.amount, "en")}`),
      html,
    });
    if (error) {
      console.error("[receipt] Resend error", error);
      return { sent: false, reason: error.message };
    }
    return { sent: true };
  } catch (e) {
    console.error("[receipt] send failed", e);
    return { sent: false, reason: "exception" };
  }
}
