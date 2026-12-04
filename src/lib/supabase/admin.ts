import "server-only";
import { createClient } from "@supabase/supabase-js";

export const MEDIA_BUCKET = "campaign-media";

export function createSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
  }
  return createClient(url, secret, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

let bucketReady = false;

export async function ensureMediaBucket() {
  const supabase = createSupabaseAdminClient();
  if (bucketReady) return supabase;

  const { data: existing } = await supabase.storage.getBucket(MEDIA_BUCKET);
  if (!existing) {
    const { error } = await supabase.storage.createBucket(MEDIA_BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024, // 5 MB
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    });
    if (error && !/already exists/i.test(error.message)) {
      throw error;
    }
  } else if (!existing.public) {
    await supabase.storage.updateBucket(MEDIA_BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    });
  }

  bucketReady = true;
  return supabase;
}
