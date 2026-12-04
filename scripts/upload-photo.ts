/**
 * Upload a candidate photo to the Supabase Storage `campaign-media` bucket
 * and update `CampaignSettings.candidatePhotoUrl` (id=1).
 * Usage: npx tsx scripts/upload-photo.ts <image-path>
 */
import fs from "fs";
import path from "path";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { PrismaClient } from "@prisma/client";

config({ path: ".env.local" });

const BUCKET = "campaign-media";

async function main() {
  const filePath = process.argv[2];
  if (!filePath || !fs.existsSync(filePath)) {
    console.error("Usage: npx tsx scripts/upload-photo.ts <image-path>");
    process.exit(1);
  }

  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const { data: existing } = await sb.storage.getBucket(BUCKET);
  if (!existing) {
    const { error } = await sb.storage.createBucket(BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    });
    if (error && !/already exists/i.test(error.message)) throw error;
    console.log(`✔ Created bucket: ${BUCKET}`);
  } else {
    console.log(`ℹ Bucket ready: ${BUCKET}`);
  }

  const bytes = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase().replace(".", "") || "jpg";
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const objectPath = `candidates/candidate-${Date.now()}.${ext === "jpeg" ? "jpg" : ext}`;

  const { error: upErr } = await sb.storage.from(BUCKET).upload(objectPath, bytes, {
    contentType: mime,
    cacheControl: "31536000",
    upsert: false,
  });
  if (upErr) throw upErr;

  const {
    data: { publicUrl },
  } = sb.storage.from(BUCKET).getPublicUrl(objectPath);

  const prisma = new PrismaClient();
  try {
    await prisma.campaignSettings.update({
      where: { id: 1 },
      data: { candidatePhotoUrl: publicUrl },
    });
  } finally {
    await prisma.$disconnect();
  }

  const head = await fetch(publicUrl, { method: "HEAD" });
  console.log(`✔ Uploaded & saved to CampaignSettings: ${publicUrl}`);
  console.log(`✔ Verified HTTP ${head.status} (${head.headers.get("content-type")}, CORS: ${head.headers.get("access-control-allow-origin")})`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
