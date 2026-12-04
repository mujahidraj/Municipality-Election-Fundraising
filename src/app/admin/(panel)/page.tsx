import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/auth";
import { PendingTable } from "@/components/admin/PendingTable";

export default async function PendingQueuePage() {
  await requireAdminPage();
  const pending = await prisma.contribution.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 500,
    select: {
      id: true,
      paymentMethod: true,
      senderAccount: true,
      trxId: true,
      amount: true,
      donorName: true,
      donorEmail: true,
      isAnonymous: true,
      createdAt: true,
    },
  });

  const rows = pending.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() }));
  const total = pending.reduce((s, p) => s + p.amount, 0);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">
          Pending Verification Queue <span className="text-slate-500">({rows.length})</span>
        </h1>
        <p className="text-xs text-slate-500">
          Cross-check each TrxID, sender and amount against the official SMS / bank alert before approving.
          Pending total (not public): <span className="font-semibold tabular">৳ {total.toLocaleString("en-IN")}</span>
        </p>
      </div>
      <PendingTable rows={rows} />
    </div>
  );
}
