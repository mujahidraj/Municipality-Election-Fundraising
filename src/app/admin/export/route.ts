import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { getAdmin } from "@/lib/auth";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { computeReceiptAuthCode, sanitizeSpreadsheetCell } from "@/lib/security";
import { writeAuditLog } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { BKASH: "bKash", NAGAD: "Nagad", BANK: "Bank", CASH: "Cash" };

function dhakaTime(d: Date | null) {
  if (!d) return "";
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}`;
}

function csvEncode(v: string | number | null | undefined): string {
  const safe = String(sanitizeSpreadsheetCell(v));
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function GET(req: NextRequest) {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ip = clientIp(req.headers);
  if (!(await distributedRateLimit(`admin-export:${admin}`, 15, 10 * 60_000))) {
    return NextResponse.json({ error: "Too many exports. Please wait." }, { status: 429 });
  }

  const format = req.nextUrl.searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const rows = await prisma.contribution.findMany({
    where: { status: "APPROVED" },
    orderBy: { verifiedAt: "asc" },
    select: {
      id: true,
      verifiedAt: true,
      createdAt: true,
      donorName: true,
      isAnonymous: true,
      anonymousSeq: true,
      amount: true,
      paymentMethod: true,
      trxId: true,
      senderAccount: true,
      donorEmail: true,
      verifiedBy: true,
      note: true,
    },
  });

  await writeAuditLog({
    actor: admin,
    action: "EXPORT_LEDGER",
    ip,
    metadata: { format, rowCount: rows.length },
  });

  const headers = [
    "Receipt Auth Code",
    "Verified At (Asia/Dhaka)",
    "Submitted At (Asia/Dhaka)",
    "Donor Name",
    "Anonymous",
    "Public Alias",
    "Amount (BDT)",
    "Method",
    "TrxID",
    "Sender Account",
    "Email",
    "Verified By",
    "Note",
  ];

  // Sanitize EVERY cell against formula/DDE injection for BOTH CSV and Excel (.xlsx)
  const data = rows.map((r) => [
    computeReceiptAuthCode({
      id: r.id,
      amount: r.amount,
      paymentMethod: r.paymentMethod,
      trxId: r.trxId,
      verifiedAt: r.verifiedAt,
    }),
    sanitizeSpreadsheetCell(dhakaTime(r.verifiedAt)),
    sanitizeSpreadsheetCell(dhakaTime(r.createdAt)),
    sanitizeSpreadsheetCell(r.donorName),
    r.isAnonymous ? "Yes" : "No",
    sanitizeSpreadsheetCell(r.isAnonymous ? `Well-Wisher #${r.anonymousSeq ?? ""}` : r.donorName),
    r.amount,
    METHOD[r.paymentMethod] ?? r.paymentMethod,
    sanitizeSpreadsheetCell(r.trxId ?? ""),
    sanitizeSpreadsheetCell(r.senderAccount ?? ""),
    sanitizeSpreadsheetCell(r.donorEmail ?? ""),
    sanitizeSpreadsheetCell(r.verifiedBy ?? ""),
    sanitizeSpreadsheetCell(r.note ?? ""),
  ]);

  const stamp = dhakaTime(new Date()).replace(/[^0-9A-Za-z_-]/g, "-");
  const filename = `verified-ledger-${stamp}.${format}`;

  if (format === "csv") {
    const body = "\uFEFF" + [headers, ...data].map((row) => row.map(csvEncode).join(",")).join("\r\n");
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store, private",
      },
    });
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "Transparent Fundraising";
  const ws = wb.addWorksheet("Verified Ledger", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(headers);
  data.forEach((r) => ws.addRow(r));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const totalRow = ws.addRow(["", "", "", "TOTAL", "", "", total]);
  totalRow.font = { bold: true };
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F3D2E" } };
  ws.getColumn(7).numFmt = "#,##0";
  const widths = [18, 20, 20, 26, 10, 22, 14, 10, 18, 18, 28, 26, 30];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store, private",
    },
  });
}
