import { requireAdminPage } from "@/lib/auth";
import { CashForm } from "@/components/admin/CashForm";

export default async function CashEntryPage() {
  await requireAdminPage();
  return (
    <div className="max-w-xl">
      <h1 className="mb-1 text-base font-bold text-slate-900">Manual Cash Entry</h1>
      <p className="mb-2 text-xs text-slate-500">
        Records an offline / in-person cash donation. It is saved as <b>APPROVED</b> immediately and counts toward the live total.
      </p>
      <CashForm />
    </div>
  );
}
