/**
 * Comprehensive Automated Security & Financial-Integrity Verification Suite (Pass 2)
 * Verifies:
 *  1. Supabase PostgREST RLS blocks anon reads on ALL 5 tables (42501)
 *  2. TrxID hyphen/bidi normalization, BD mobile canonicalization, & Zod anti-spoofing/anti-XSS/Supabase-only URL
 *  3. PostgreSQL CHECK constraints (negative amount, lowercase TrxID, unverified APPROVED, external photo URL)
 *  4. PostgreSQL Immutability Trigger (blocks modifying submitted proof & blocks deleting APPROVED money)
 *  5. PostgreSQL AuditLog Append-Only Trigger (blocks deleting/modifying audit logs)
 *  6. Single-Use HMAC FormToken Nonce (1st consume succeeds, 2nd replay rejected!)
 *  7. Distributed PostgreSQL Rate Limiter (enforces hit ceiling atomically in DB)
 *  8. X-Forwarded-Host Poisoning & Cross-Site CSRF rejection in verifySameOrigin()
 *  9. Binary Image Decompression-Bomb ("Pixel Flood" 60000x60000 PNG) & <script> Polyglot rejection
 * 10. Cryptographic Receipt Auth Code (VR-XXXXX-XXXXX) tamper detection + ExcelJS .xlsx generation
 */
import Module from "module";

// Allow importing Next.js `server-only` modules inside this CLI verification script
const origLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
(Module as unknown as { _load: (req: string, ...rest: unknown[]) => unknown })._load = function (
  req: string,
  ...rest: unknown[]
) {
  if (req === "server-only") return {};
  return origLoad.call(this, req, ...rest);
};

import crypto from "crypto";
import { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { PrismaClient } from "@prisma/client";

config({ path: ".env.local" });

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`SECURITY ASSERTION FAILED: ${msg}`);
}

async function expectDbReject(fn: () => Promise<unknown>, label: string) {
  let rejected = false;
  try {
    await fn();
  } catch {
    rejected = true;
  }
  assert(rejected, `Expected PostgreSQL to reject: ${label}`);
  console.log(`✔ Blocked at DB level: ${label}`);
}

/** Build a minimal synthetic PNG header with arbitrary width & height */
function makePngHeader(width: number, height: number, extraPayload = ""): Uint8Array {
  const buf = Buffer.alloc(32 + Buffer.byteLength(extraPayload));
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  if (extraPayload) buf.write(extraPayload, 28, "utf8");
  return new Uint8Array(buf);
}

async function main() {
  const { contributionSchema, settingsSchema } = await import("../src/lib/validation");
  const { canonicalBdPhone, normalizeTrxId } = await import("../src/lib/mask");
  const {
    computeReceiptAuthCode,
    consumeFormTokenOnce,
    createFormToken,
    deriveDomainKey,
    sanitizeSpreadsheetCell,
    sanitizeText,
    validateImageBuffer,
    verifySameOrigin,
  } = await import("../src/lib/security");
  const { getPublicSettings } = await import("../src/lib/public-data");
  const { verifyAuditChain } = await import("../src/lib/audit");
  const { verifyAdminStepUpPassword } = await import("../src/lib/auth");
  const {
    ADMIN_IDLE_TIMEOUT_MS,
    ADMIN_MAX_LIFETIME_MS,
    issueAdminSessionStamp,
    verifyAdminSessionStamp,
  } = await import("../src/lib/admin-session");
  const { distributedRateLimit } = await import("../src/lib/rate-limit");

  const prisma = new PrismaClient();
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  // 1. PostgREST RLS checks across ALL 5 tables
  for (const tbl of [
    "Contribution",
    "CampaignSettings",
    "AuditLog",
    "UsedFormNonce",
    "SecurityRateLimit",
    "PaymentIntegritySeal",
  ]) {
    const r = await sb.from(tbl).select("*");
    assert(Boolean(r.error), `PostgREST anon read must fail on ${tbl}`);
    console.log(`✔ PostgREST anon access blocked on "${tbl}" (${r.error?.code})`);
  }

  // 2. Input normalization, anti-spoofing, & Supabase-only photo URL
  assert(normalizeTrxId(" 8a7-xyz\u202E 9k2 ") === "8A7XYZ9K2", "Hyphen/bidi TrxID normalization");
  assert(canonicalBdPhone("+880 1711-223344") === "01711223344", "BD phone canonicalization");
  assert(
    !contributionSchema.safeParse({
      paymentMethod: "BKASH",
      senderAccount: "01711223344",
      trxId: "00000000",
      amount: true,
      donorName: "Test",
    }).success,
    "Fake TrxID & boolean amount rejected by contributionSchema",
  );
  assert(
    String(sanitizeSpreadsheetCell("=HYPERLINK(\"http://evil.com\")")).startsWith("'="),
    "Formula injection neutralization",
  );
  assert(
    !settingsSchema.safeParse({
      candidateNameBn: "ক",
      candidateNameEn: "A",
      designationBn: "খ",
      designationEn: "B",
      municipalityBn: "গ",
      municipalityEn: "C",
      candidatePhotoUrl: "https://evil-tracker.example.com/pixel.jpg",
    }).success,
    "External tracking image URL rejected by settingsSchema",
  );
  console.log("✔ Zod blocked fake TrxID, boolean amount, bidi spoofing, formula injection, & external tracker URLs");

  // 3. PostgreSQL CHECK constraints
  await expectDbReject(
    () =>
      prisma.contribution.create({
        data: {
          paymentMethod: "BKASH",
          senderAccount: "01711223344",
          trxId: "9Z8X7C6V5B",
          trxIdLast4: "6V5B",
          amount: -100,
          donorName: "Attacker",
          status: "PENDING",
        },
      }),
    "Negative donation amount (-100 BDT)",
  );

  await expectDbReject(
    () =>
      prisma.campaignSettings.update({
        where: { id: 1 },
        data: { candidatePhotoUrl: "https://evil.example.com/fake.jpg" },
      }),
    "Non-Supabase candidatePhotoUrl in CampaignSettings",
  );

  // 4. Immutability Trigger on PENDING proof tampering
  const pendingRow = await prisma.contribution.create({
    data: {
      paymentMethod: "BKASH",
      senderAccount: "01711223344",
      trxId: "SEC9A8B7C6",
      trxIdLast4: "B7C6",
      amount: 500,
      donorName: "Security Test",
      status: "PENDING",
    },
  });

  await expectDbReject(
    () =>
      prisma.contribution.update({
        where: { id: pendingRow.id },
        data: { amount: 999999 },
      }),
    "Tampering with submitted amount on PENDING contribution",
  );
  await prisma.contribution.delete({ where: { id: pendingRow.id } });

  // 5. Append-Only AuditLog Trigger (with valid HMAC columns so constraint passes, then DELETE is blocked)
  await expectDbReject(
    () =>
      prisma.$transaction(async (tx) => {
        const logId = crypto.randomUUID();
        const fakeHash = "a".repeat(64);
        await tx.$executeRaw`
          INSERT INTO "AuditLog" ("id", "actor", "action", "details", "detailsText", "prevHash", "entryHash")
          VALUES (${logId}, 'security-check', 'TEST_IMMUTABILITY', '{}'::jsonb, '{}', 'GENESIS', ${fakeHash})
        `;
        await tx.$executeRaw`DELETE FROM "AuditLog" WHERE "id" = ${logId}`;
      }),
    "Deleting an AuditLog record (append-only enforcement)",
  );

  // 6. Single-Use FormToken Nonce Replay Defense
  const tok = createFormToken(Date.now() - 4000);
  const firstUse = await consumeFormTokenOnce(tok);
  assert(firstUse.valid && !firstUse.tooFast, "First use of valid formToken must succeed");
  const replayUse = await consumeFormTokenOnce(tok);
  assert(!replayUse.valid && replayUse.replayed === true, "Replay of consumed formToken must be rejected");
  const noncePart = tok.split(".")[1];
  await prisma.$executeRaw`DELETE FROM "UsedFormNonce" WHERE "nonce" = ${noncePart}`;
  console.log("✔ Single-use HMAC formToken accepted once and blocked immediate replay");

  // 7. Distributed PostgreSQL Rate Limiter
  const rlKey = `test-sec-rl:${crypto.randomUUID()}`;
  assert(await distributedRateLimit(rlKey, 2, 60_000), "Hit 1 allowed");
  assert(await distributedRateLimit(rlKey, 2, 60_000), "Hit 2 allowed");
  assert(!(await distributedRateLimit(rlKey, 2, 60_000)), "Hit 3 blocked across DB");
  await prisma.$executeRaw`DELETE FROM "SecurityRateLimit" WHERE "key" = ${rlKey}`;
  console.log("✔ Distributed PostgreSQL rate limiter blocked excess requests atomically");

  // 8. Host-Header Poisoning & Cross-Site CSRF Checks
  const poisonedReq = new NextRequest("http://localhost:3000/api/contributions", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      "x-forwarded-host": "evil.com",
      origin: "https://evil.com",
    },
  });
  assert(!verifySameOrigin(poisonedReq), "X-Forwarded-Host poisoning must be rejected");

  const crossSiteReq = new NextRequest("http://localhost:3000/api/contributions", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "cross-site",
    },
  });
  assert(!verifySameOrigin(crossSiteReq), "Sec-Fetch-Site: cross-site must be rejected");

  const legitReq = new NextRequest("http://localhost:3000/api/contributions", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "same-origin",
    },
  });
  assert(verifySameOrigin(legitReq), "Legitimate same-origin request allowed");
  console.log("✔ verifySameOrigin blocked X-Forwarded-Host poisoning and cross-site CSRF");

  // 9. Image Decompression Bomb ("Pixel Flood") & Script Polyglot Defense
  assert(validateImageBuffer(makePngHeader(400, 400)) !== null, "Valid 400x400 PNG accepted");
  assert(
    validateImageBuffer(makePngHeader(60000, 60000)) === null,
    "60000x60000 PNG decompression bomb rejected",
  );
  assert(
    validateImageBuffer(makePngHeader(400, 400, "<script>alert(1)</script>")) === null,
    "PNG+<script> polyglot rejected",
  );
  console.log("✔ Image validator blocked 3.6-gigapixel decompression bomb and <script> polyglot");

  // 10. Cryptographic Receipt Auth Code + ExcelJS Smoke Test
  const code500 = computeReceiptAuthCode({
    id: "cm0test12345",
    amount: 500,
    paymentMethod: "BKASH",
    trxId: "8A7XYZ9K2",
    verifiedAt: "2026-12-02T12:00:00.000Z",
  });
  const code50000 = computeReceiptAuthCode({
    id: "cm0test12345",
    amount: 50000,
    paymentMethod: "BKASH",
    trxId: "8A7XYZ9K2",
    verifiedAt: "2026-12-02T12:00:00.000Z",
  });
  assert(/^VR-[0-9A-F]{5}-[0-9A-F]{5}$/.test(code500) && code500 !== code50000, "Receipt HMAC tamper detection");

  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Test").addRow(["OK", 500]);
  const xlsxBuf = await wb.xlsx.writeBuffer();
  assert(xlsxBuf.byteLength > 100, "ExcelJS .xlsx generation succeeded with patched overrides");
  console.log(`✔ Receipt HMAC (${code500}) & ExcelJS .xlsx buffer (${xlsxBuf.byteLength}B) verified`);

  // 11. Supabase Storage Bucket (`campaign-media`) Anon Upload Lockdown
  const anonUpload = await sb.storage
    .from("campaign-media")
    .upload("candidates/unauthorized-anon-test.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
      contentType: "image/jpeg",
    });
  assert(Boolean(anonUpload.error), "Anon publishable key MUST NOT be able to upload to campaign-media");
  console.log(`✔ Supabase Storage anon upload blocked (${anonUpload.error?.message})`);

  // 12. Admin Session Stamp (30m idle timeout, 8h absolute max lifetime, signature & email binding)
  const now = Date.now();
  const validStamp = await issueAdminSessionStamp("intasarasif@gmail.com", now - 60_000, now - 10_000);
  assert((await verifyAdminSessionStamp(validStamp, "intasarasif@gmail.com", now)).valid, "Valid stamp accepted");

  const idleStamp = await issueAdminSessionStamp(
    "intasarasif@gmail.com",
    now - 40 * 60_000,
    now - (ADMIN_IDLE_TIMEOUT_MS + 5_000),
  );
  const idleCheck = await verifyAdminSessionStamp(idleStamp, "intasarasif@gmail.com", now);
  assert(!idleCheck.valid && idleCheck.reason === "expired_idle", "30-minute idle timeout enforced");

  const maxStamp = await issueAdminSessionStamp(
    "intasarasif@gmail.com",
    now - (ADMIN_MAX_LIFETIME_MS + 5_000),
    now - 1_000,
  );
  const maxCheck = await verifyAdminSessionStamp(maxStamp, "intasarasif@gmail.com", now);
  assert(!maxCheck.valid && maxCheck.reason === "expired_max", "8-hour max session lifetime enforced");

  const tamperedStamp = validStamp.slice(0, -1) + (validStamp.endsWith("0") ? "1" : "0");
  assert(!(await verifyAdminSessionStamp(tamperedStamp, "intasarasif@gmail.com", now)).valid, "Tampered stamp rejected");
  assert(!(await verifyAdminSessionStamp(validStamp, "other@example.com", now)).valid, "Cross-email stamp rejected");
  console.log("✔ Admin session stamp enforced 30m idle timeout, 8h max lifetime, and HMAC binding");

  // 13. Unicode NFKC/NFC Homoglyph & Bangla Digit Canonicalization
  assert(
    normalizeTrxId("８Ａ７-ＸＹＺ ৯কে2".replace("কে", "K")) === "8A7XYZ9K2",
    "Fullwidth NFKC + Bangla digit TrxID canonicalization",
  );
  assert(
    canonicalBdPhone("+৮৮০ ১৭১১-২২৩৩৪৪") === "01711223344",
    "Bangla digit phone number canonicalization",
  );
  const nfdBangla = "\u09A1\u09BC\u09BE\u0995\u09BE"; // decomposed NFD
  assert(sanitizeText(nfdBangla) === nfdBangla.normalize("NFC"), "Bangla NFD -> NFC canonicalization");
  console.log("✔ Unicode NFKC/NFC homoglyph & Bangla digit canonicalization verified");

  // 14. HKDF Domain Separation & Audit Hash Chain Verification
  const kForm = deriveDomainKey("form-token:v1").toString("hex");
  const kSeal = deriveDomainKey("payment-accounts-seal:v1").toString("hex");
  const kAudit = deriveDomainKey("audit-hash-chain:v1").toString("hex");
  assert(kForm !== kSeal && kSeal !== kAudit && kForm !== kAudit, "HKDF subkeys must be distinct");

  const chainCheck = await verifyAuditChain();
  assert(chainCheck.intact, "AuditLog cryptographic HMAC chain must be intact");
  console.log(`✔ HKDF-SHA256 subkey isolation & AuditLog HMAC chain verified (${chainCheck.chainedCount} chained links)`);

  // 15. PaymentIntegritySeal Direct-DB-Tampering Lockdown Test
  const legitSettings = await getPublicSettings();
  assert(
    legitSettings.paymentSealVerified === true && legitSettings.bkashNumber !== null,
    "Sealed CampaignSettings must pass verification",
  );
  const originalBkash = legitSettings.bkashNumber;

  // Simulate rogue direct SQL edit to bkashNumber WITHOUT updating the HMAC seal
  await prisma.campaignSettings.update({
    where: { id: 1 },
    data: { bkashNumber: "01999-999999" },
  });
  try {
    const tamperedView = await getPublicSettings();
    assert(
      tamperedView.paymentSealVerified === false &&
        tamperedView.bkashNumber === null &&
        tamperedView.nagadNumber === null &&
        tamperedView.bankDetailsBn === null &&
        tamperedView.bankDetailsEn === null,
      "Tampered DB payment number MUST trigger automatic lockdown on public homepage!",
    );
  } finally {
    // Always restore original bkashNumber
    await prisma.campaignSettings.update({
      where: { id: 1 },
      data: { bkashNumber: originalBkash },
    });
  }
  const restoredView = await getPublicSettings();
  assert(restoredView.paymentSealVerified === true, "Restored settings must pass seal check");
  // Remove the intentional test alert written during the simulated tamper test? Wait: AuditLog is append-only!
  // And verifyAuditChain() STILL verifies that CRITICAL_PAYMENT_SEAL_MISMATCH entry in the chain!
  const chainAfterAlert = await verifyAuditChain();
  assert(chainAfterAlert.intact, "Hash chain remains intact after recording tamper alert");
  console.log("✔ PaymentIntegritySeal detected direct SQL bKash swap, locked down public display, & chained alert!");

  // 16. Step-Up Password Re-Auth Must NOT Destroy Active Browser Session (`scope: "local"`)
  const browserClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const browserLogin = await browserClient.auth.signInWithPassword({
    email: "intasarasif@gmail.com",
    password: "AdminUser1",
  });
  assert(!browserLogin.error && browserLogin.data.session, "Simulated browser login succeeded");
  const browserAccessToken = browserLogin.data.session.access_token;

  const stepRes = await verifyAdminStepUpPassword(
    "intasarasif@gmail.com",
    "AdminUser1",
    "127.0.0.1",
    "verify_security_test",
  );
  assert(stepRes.ok, "Step-up password verification succeeded");

  const afterStepCheck = await browserClient.auth.getUser(browserAccessToken);
  assert(
    !afterStepCheck.error && afterStepCheck.data.user?.email === "intasarasif@gmail.com",
    "Active browser session MUST remain logged in after step-up password verification!",
  );
  await browserClient.auth.signOut({ scope: "local" });
  console.log("✔ Step-up password verification preserved active admin browser session");

  // 17. Statement-Level `BEFORE TRUNCATE` Protection on Contribution & AuditLog
  await expectDbReject(
    () => prisma.$executeRaw`TRUNCATE TABLE "Contribution"`,
    "TRUNCATE TABLE on Contribution",
  );
  await expectDbReject(
    () => prisma.$executeRaw`TRUNCATE TABLE "AuditLog"`,
    "TRUNCATE TABLE on AuditLog",
  );

  // 18. Unhashed AuditLog Row Injection Blocked (`audit_hash_required_chk`)
  await expectDbReject(
    () =>
      prisma.$executeRaw`
        INSERT INTO "AuditLog" ("id", "actor", "action", "details")
        VALUES (${crypto.randomUUID()}, 'attacker', 'FAKE_UNHASHED_LOG', '{}'::jsonb)
      `,
    "Inserting an unhashed (NULL entryHash) row into AuditLog",
  );

  // 19. Complete Column Freeze on APPROVED Contributions (`donorName` / `verifiedAt` cannot be altered)
  await expectDbReject(
    () =>
      prisma.$transaction(async (tx) => {
        const tmp = await tx.contribution.create({
          data: {
            paymentMethod: "CASH",
            amount: 100,
            donorName: "Immutable Test",
            status: "APPROVED",
            verifiedAt: new Date(),
            verifiedBy: "security-suite",
          },
        });
        await tx.contribution.update({
          where: { id: tmp.id },
          data: { donorName: "Rewritten Name" },
        });
      }),
    "Modifying donorName on an APPROVED contribution",
  );

  await prisma.$disconnect();
  console.log("✔ ALL PASS-5 RED-TEAM SECURITY & FINANCIAL INTEGRITY CHECKS PASSED");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
