/**
 * One-off: create (or confirm) an admin user in Supabase Auth.
 * Usage: npx tsx scripts/create-admin.ts <email> <password>
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.error("Usage: npx tsx scripts/create-admin.ts <email> <password>");
    process.exit(1);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const secret = process.env.SUPABASE_SECRET_KEY!;
  const supabase = createClient(url, secret, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) {
    if (/already/i.test(error.message)) {
      console.log(`ℹ User ${email} already exists.`);
      return;
    }
    throw error;
  }
  console.log(`✔ Admin user created: ${data.user?.email}`);
  console.log("  Make sure this email is listed in ADMIN_EMAILS.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
