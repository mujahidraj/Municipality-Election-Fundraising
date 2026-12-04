import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/auth";
import { SettingsForm } from "@/components/admin/SettingsForm";

export default async function SettingsPage() {
  await requireAdminPage();
  const s = await prisma.campaignSettings.findUnique({ where: { id: 1 } });
  const initial = {
    candidateNameBn: s?.candidateNameBn ?? "",
    candidateNameEn: s?.candidateNameEn ?? "",
    designationBn: s?.designationBn ?? "",
    designationEn: s?.designationEn ?? "",
    municipalityBn: s?.municipalityBn ?? "",
    municipalityEn: s?.municipalityEn ?? "",
    candidatePhotoUrl: s?.candidatePhotoUrl ?? "",
    targetAmount: s?.targetAmount != null ? String(s.targetAmount) : "",
    showTarget: s?.showTarget ?? false,
    bkashNumber: s?.bkashNumber ?? "",
    bkashType: s?.bkashType ?? "",
    nagadNumber: s?.nagadNumber ?? "",
    nagadType: s?.nagadType ?? "",
    bankDetailsBn: s?.bankDetailsBn ?? "",
    bankDetailsEn: s?.bankDetailsEn ?? "",
  };
  return (
    <div className="max-w-4xl">
      <h1 className="mb-1 text-base font-bold text-slate-900">Campaign Settings</h1>
      <p className="mb-2 text-xs text-slate-500">
        Changes appear on the public site immediately.
        {s?.updatedAt && <> Last saved: {s.updatedAt.toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}</>}
      </p>
      <SettingsForm initial={initial} />
    </div>
  );
}
