import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { getAdmin } from "@/lib/auth";
import { ensureMediaBucket, MEDIA_BUCKET } from "@/lib/supabase/admin";
import { prisma } from "@/lib/prisma";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { validateImageBuffer, verifySameOrigin } from "@/lib/security";
import { writeAuditLog } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const admin = await getAdmin();
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const ip = clientIp(req.headers);
  if (!(await distributedRateLimit(`admin-upload:${admin}`, 10, 10 * 60_000))) {
    return NextResponse.json(
      { ok: false, error: "Too many uploads. Please wait a few minutes." },
      { status: 429 },
    );
  }

  const contentLength = Number(req.headers.get("content-length") || "0");
  if (contentLength > MAX_BYTES + 65_536) {
    return NextResponse.json({ ok: false, error: "Image must be under 5 MB" }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid upload payload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "No image file provided" }, { status: 400 });
  }
  if (file.size < 32 || file.size > MAX_BYTES) {
    return NextResponse.json({ ok: false, error: "Image must be under 5 MB" }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validated = validateImageBuffer(bytes);
  if (!validated) {
    return NextResponse.json(
      { ok: false, error: "Invalid image or dimensions outside 32×32 – 4096×4096 px" },
      { status: 400 },
    );
  }

  try {
    const supabase = await ensureMediaBucket();
    const uuid = crypto.randomUUID();
    const objectPath = `candidates/candidate-${Date.now()}-${uuid}.${validated.ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(objectPath, bytes, {
        contentType: validated.mime,
        cacheControl: "31536000",
        upsert: false,
      });

    if (uploadErr) {
      console.error("[admin/upload]", uploadErr);
      return NextResponse.json({ ok: false, error: "Storage upload failed" }, { status: 500 });
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(objectPath);

    await prisma.campaignSettings.updateMany({
      where: { id: 1 },
      data: { candidatePhotoUrl: publicUrl },
    });

    await writeAuditLog({
      actor: admin,
      action: "UPLOAD_CANDIDATE_PHOTO",
      targetId: objectPath,
      ip,
      metadata: {
        url: publicUrl,
        size: bytes.length,
        mime: validated.mime,
        width: validated.width,
        height: validated.height,
      },
    });

    revalidatePath("/");
    revalidatePath("/admin", "layout");

    return NextResponse.json(
      { ok: true, url: publicUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("[admin/upload] exception", e);
    return NextResponse.json(
      { ok: false, error: "Storage upload failed. Check server configuration." },
      { status: 500 },
    );
  }
}
